//! 대량 GLB 바이너리 프리플라이트 검증기 (무의존성 glTF 2.0 JSON·BIN·바닥 접지·예산 게이트).

#![deny(unsafe_code)]

use std::time::Instant;

use crate::ipc_protocol::crc32_ieee;
use crate::parallel_pool::parallel_map_deterministic;
use crate::BridgeError;

use super::{
    bad_payload, Batch3dGlbPreflightBatchResult, Batch3dGlbPreflightItem,
    Batch3dGlbPreflightItemResult, Batch3dGlbPreflightViolationMask,
    BATCH3D_GLB_GROUND_Y_TOLERANCE_M, BATCH3D_MAX_GLB_ITEMS,
};

const GLB_MAGIC: u32 = 0x4654_6C67; // "glTF"
const GLB_CHUNK_JSON: u32 = 0x4E4F_534A; // "JSON"
const GLB_CHUNK_BIN: u32 = 0x004E_4942; // "BIN\0"
const MAX_JSON_DEPTH: usize = 32;
const GLB_PARALLEL_MIN_ITEMS: usize = 4;
const GLB_PARALLEL_MIN_TOTAL_BYTES: usize = 8_192;

#[derive(Debug, Clone)]
enum JsonVal {
    Null,
    Bool,
    Num(f64),
    Str(String),
    Arr(Vec<JsonVal>),
    Obj(Vec<(String, JsonVal)>),
}

impl JsonVal {
    fn get(&self, key: &str) -> Option<&JsonVal> {
        let Self::Obj(entries) = self else { return None };
        entries.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    fn as_arr(&self) -> Option<&[JsonVal]> {
        match self {
            Self::Arr(v) => Some(v),
            _ => None,
        }
    }

    fn as_str(&self) -> Option<&str> {
        match self {
            Self::Str(s) => Some(s),
            _ => None,
        }
    }

    fn as_usize(&self) -> Option<usize> {
        let Self::Num(n) = self else { return None };
        (n.is_finite() && *n >= 0.0 && *n <= (usize::MAX as f64)).then_some(*n as usize)
    }

    fn as_f32(&self) -> Option<f32> {
        let Self::Num(n) = self else { return None };
        let v = *n as f32;
        v.is_finite().then_some(v)
    }
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn skip_ws(&mut self) {
        while let Some(&b) = self.bytes.get(self.pos) {
            if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
                self.pos += 1;
            } else {
                break;
            }
        }
    }

    fn parse_value(&mut self, depth: usize) -> Option<JsonVal> {
        if depth > MAX_JSON_DEPTH {
            return None;
        }
        self.skip_ws();
        match *self.bytes.get(self.pos)? {
            b'{' => self.parse_object(depth + 1),
            b'[' => self.parse_array(depth + 1),
            b'"' => self.parse_string().map(JsonVal::Str),
            b't' if self.bytes.get(self.pos..self.pos + 4) == Some(b"true") => {
                self.pos += 4;
                Some(JsonVal::Bool)
            }
            b'f' if self.bytes.get(self.pos..self.pos + 5) == Some(b"false") => {
                self.pos += 5;
                Some(JsonVal::Bool)
            }
            b'n' if self.bytes.get(self.pos..self.pos + 4) == Some(b"null") => {
                self.pos += 4;
                Some(JsonVal::Null)
            }
            b'-' | b'0'..=b'9' => self.parse_number().map(JsonVal::Num),
            _ => None,
        }
    }

    fn parse_string(&mut self) -> Option<String> {
        if self.bytes.get(self.pos) != Some(&b'"') {
            return None;
        }
        self.pos += 1;
        let mut out = String::new();
        while let Some(&b) = self.bytes.get(self.pos) {
            self.pos += 1;
            match b {
                b'"' => return Some(out),
                b'\\' => {
                    let esc = *self.bytes.get(self.pos)?;
                    self.pos += 1;
                    match esc {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000C}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let hex = std::str::from_utf8(self.bytes.get(self.pos..self.pos + 4)?).ok()?;
                            let code = u32::from_str_radix(hex, 16).ok()?;
                            self.pos += 4;
                            out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                        }
                        _ => return None,
                    }
                }
                c if c < 0x20 => return None,
                other if other < 0x80 => out.push(char::from(other)),
                _ => {
                    let rest = std::str::from_utf8(&self.bytes[self.pos - 1..]).ok()?;
                    let ch = rest.chars().next()?;
                    out.push(ch);
                    self.pos += ch.len_utf8() - 1;
                }
            }
        }
        None
    }

    fn parse_number(&mut self) -> Option<f64> {
        let start = self.pos;
        if self.bytes.get(self.pos) == Some(&b'-') {
            self.pos += 1;
        }
        while let Some(&b) = self.bytes.get(self.pos) {
            if matches!(b, b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-') {
                self.pos += 1;
            } else {
                break;
            }
        }
        let s = std::str::from_utf8(self.bytes.get(start..self.pos)?).ok()?;
        let n = s.parse::<f64>().ok()?;
        n.is_finite().then_some(n)
    }

    fn parse_array(&mut self, depth: usize) -> Option<JsonVal> {
        self.pos += 1;
        let mut items = Vec::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b']') {
            self.pos += 1;
            return Some(JsonVal::Arr(items));
        }
        loop {
            items.push(self.parse_value(depth)?);
            self.skip_ws();
            match *self.bytes.get(self.pos)? {
                b',' => self.pos += 1,
                b']' => {
                    self.pos += 1;
                    return Some(JsonVal::Arr(items));
                }
                _ => return None,
            }
        }
    }

    fn parse_object(&mut self, depth: usize) -> Option<JsonVal> {
        self.pos += 1;
        let mut entries = Vec::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b'}') {
            self.pos += 1;
            return Some(JsonVal::Obj(entries));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            if self.bytes.get(self.pos) != Some(&b':') {
                return None;
            }
            self.pos += 1;
            entries.push((key, self.parse_value(depth)?));
            self.skip_ws();
            match *self.bytes.get(self.pos)? {
                b',' => self.pos += 1,
                b'}' => {
                    self.pos += 1;
                    return Some(JsonVal::Obj(entries));
                }
                _ => return None,
            }
        }
    }
}

fn parse_json_strict(bytes: &[u8]) -> Option<JsonVal> {
    let mut parser = JsonParser { bytes, pos: 0 };
    let val = parser.parse_value(0)?;
    parser.skip_ws();
    (parser.pos == bytes.len()).then_some(val)
}

fn probe_image_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && bytes[0..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.len() >= 28
        && bytes[0..12] == [0xAB, b'K', b'T', b'X', b' ', b'2', b'0', 0xBB, 0x0D, 0x0A, 0x1A, 0x0A]
    {
        let w = u32::from_le_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        let h = u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]);
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
        let mut i = 2usize;
        while i + 4 <= bytes.len() && bytes[i] == 0xFF {
            let marker = bytes[i + 1];
            if marker == 0xD9 || marker == 0xDA {
                break;
            }
            let seg_len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
            if seg_len < 2 || i + 2 + seg_len > bytes.len() {
                break;
            }
            if matches!(marker, 0xC0..=0xC3) && seg_len >= 7 {
                let h = u32::from(u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]));
                let w = u32::from(u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]));
                return (w > 0 && h > 0).then_some((w, h));
            }
            i += 2 + seg_len;
        }
    }
    None
}

fn extend_bounds_from_accessor(
    accessor: &JsonVal,
    buffer_views: &[JsonVal],
    bin_chunk: Option<&[u8]>,
    bounds: &mut Option<([f32; 3], [f32; 3])>,
) {
    let mut update = |pt: [f32; 3]| {
        if !pt.iter().all(|v| v.is_finite()) {
            return;
        }
        match bounds {
            Some((mn, mx)) => {
                for axis in 0..3 {
                    mn[axis] = mn[axis].min(pt[axis]);
                    mx[axis] = mx[axis].max(pt[axis]);
                }
            }
            None => *bounds = Some((pt, pt)),
        }
    };
    let count = accessor.get("count").and_then(JsonVal::as_usize).unwrap_or(0);
    let comp_type = accessor.get("componentType").and_then(JsonVal::as_usize).unwrap_or(0);
    let acc_type = accessor.get("type").and_then(JsonVal::as_str).unwrap_or("");
    let mut read_from_bin = false;
    if comp_type == 5126 && acc_type == "VEC3" && count > 0 {
        if let (Some(bin), Some(bv_idx)) = (bin_chunk, accessor.get("bufferView").and_then(JsonVal::as_usize)) {
            if let Some(bv) = buffer_views.get(bv_idx) {
                let bv_off = bv.get("byteOffset").and_then(JsonVal::as_usize).unwrap_or(0);
                let bv_len = bv.get("byteLength").and_then(JsonVal::as_usize).unwrap_or(0);
                let stride = bv.get("byteStride").and_then(JsonVal::as_usize).unwrap_or(12).max(12);
                let acc_off = accessor.get("byteOffset").and_then(JsonVal::as_usize).unwrap_or(0);
                let start = bv_off.saturating_add(acc_off);
                let bv_end = bv_off.saturating_add(bv_len).min(bin.len());
                for v in 0..count {
                    let Some(off) = v.checked_mul(stride).and_then(|s| start.checked_add(s)) else {
                        break;
                    };
                    if off + 12 > bv_end {
                        break;
                    }
                    let x = f32::from_le_bytes([bin[off], bin[off + 1], bin[off + 2], bin[off + 3]]);
                    let y = f32::from_le_bytes([bin[off + 4], bin[off + 5], bin[off + 6], bin[off + 7]]);
                    let z = f32::from_le_bytes([bin[off + 8], bin[off + 9], bin[off + 10], bin[off + 11]]);
                    update([x, y, z]);
                    read_from_bin = true;
                }
            }
        }
    }
    if !read_from_bin {
        if let (Some(mn), Some(mx)) = (
            accessor.get("min").and_then(JsonVal::as_arr),
            accessor.get("max").and_then(JsonVal::as_arr),
        ) {
            if mn.len() >= 3 && mx.len() >= 3 {
                if let (Some(x0), Some(y0), Some(z0), Some(x1), Some(y1), Some(z1)) = (
                    mn[0].as_f32(), mn[1].as_f32(), mn[2].as_f32(),
                    mx[0].as_f32(), mx[1].as_f32(), mx[2].as_f32(),
                ) {
                    update([x0, y0, z0]);
                    update([x1, y1, z1]);
                }
            }
        }
    }
}

fn preflight_single_glb(
    item: &Batch3dGlbPreflightItem,
) -> Result<Batch3dGlbPreflightItemResult, BridgeError> {
    if item.asset_id.is_empty() || item.asset_id.len() > 256 {
        return Err(bad_payload("asset_id", "asset_id는 1..=256 바이트 UTF-8이어야 합니다"));
    }
    let started = Instant::now();
    let bytes = &item.glb_bytes;
    let file_bytes = u32::try_from(bytes.len()).unwrap_or(u32::MAX);
    let glb_crc32 = crc32_ieee(bytes);
    let budget = item.profile.budget();
    let mut mask = 0u32;

    if file_bytes > budget.max_file_bytes {
        mask |= Batch3dGlbPreflightViolationMask::FILE_SIZE_OVER_BUDGET;
    }

    let (mut json_chunk, mut bin_chunk): (Option<&[u8]>, Option<&[u8]>) = (None, None);
    if bytes.len() < 12 {
        mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_HEADER;
    } else {
        let magic = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        let version = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        let total_len = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
        if magic != GLB_MAGIC || version != 2 || total_len != bytes.len() {
            mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_HEADER;
        } else {
            let (mut offset, mut chunk_idx) = (12usize, 0usize);
            while offset < bytes.len() {
                if offset + 8 > bytes.len() {
                    mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_CHUNKS;
                    break;
                }
                let clen = u32::from_le_bytes([
                    bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3],
                ]) as usize;
                let ctype = u32::from_le_bytes([
                    bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7],
                ]);
                offset += 8;
                let Some(end) = offset.checked_add(clen) else {
                    mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_CHUNKS;
                    break;
                };
                if (clen & 3) != 0 || end > bytes.len() {
                    mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_CHUNKS;
                    break;
                }
                if chunk_idx == 0 {
                    if ctype != GLB_CHUNK_JSON {
                        mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_CHUNKS;
                        break;
                    }
                    json_chunk = Some(&bytes[offset..end]);
                } else if ctype == GLB_CHUNK_BIN && bin_chunk.is_none() {
                    bin_chunk = Some(&bytes[offset..end]);
                }
                offset = end;
                chunk_idx += 1;
            }
            if json_chunk.is_none() {
                mask |= Batch3dGlbPreflightViolationMask::INVALID_GLB_CHUNKS;
            }
        }
    }

    let (mut triangle_count, mut draw_call_count, mut material_count) = (0u32, 0u32, 0u32);
    let mut max_tex_dim = item.declared_max_texture_dim;
    let mut est_vram = 0u64;
    let mut bounds: Option<([f32; 3], [f32; 3])> = None;

    if let Some(raw_json) = json_chunk {
        let trimmed = raw_json
            .iter()
            .rposition(|&b| b != b' ' && b != 0)
            .map(|end| &raw_json[..=end])
            .unwrap_or(&[]);
        if let Some(root) = parse_json_strict(trimmed) {
            let accessors = root.get("accessors").and_then(JsonVal::as_arr).unwrap_or(&[]);
            let buffer_views = root.get("bufferViews").and_then(JsonVal::as_arr).unwrap_or(&[]);
            let meshes = root.get("meshes").and_then(JsonVal::as_arr).unwrap_or(&[]);
            let materials = root.get("materials").and_then(JsonVal::as_arr).unwrap_or(&[]);
            let images = root.get("images").and_then(JsonVal::as_arr).unwrap_or(&[]);
            material_count = u32::try_from(materials.len()).unwrap_or(u32::MAX);

            for mesh in meshes {
                for prim in mesh.get("primitives").and_then(JsonVal::as_arr).unwrap_or(&[]) {
                    draw_call_count = draw_call_count.saturating_add(1);
                    let mode = prim.get("mode").and_then(JsonVal::as_usize).unwrap_or(4);
                    let pos_idx = prim
                        .get("attributes")
                        .and_then(|a| a.get("POSITION"))
                        .and_then(JsonVal::as_usize);
                    if let Some(acc) = pos_idx.and_then(|i| accessors.get(i)) {
                        extend_bounds_from_accessor(acc, buffer_views, bin_chunk, &mut bounds);
                    }
                    let elem_count = prim
                        .get("indices")
                        .and_then(JsonVal::as_usize)
                        .or(pos_idx)
                        .and_then(|i| accessors.get(i))
                        .and_then(|acc| acc.get("count"))
                        .and_then(JsonVal::as_usize)
                        .unwrap_or(0);
                    let tris = match mode {
                        4 => elem_count / 3,
                        5 | 6 => elem_count.saturating_sub(2),
                        _ => 0,
                    };
                    triangle_count = triangle_count.saturating_add(u32::try_from(tris).unwrap_or(u32::MAX));
                }
            }

            if let Some(bin) = bin_chunk {
                for img in images {
                    if let Some(bv) = img
                        .get("bufferView")
                        .and_then(JsonVal::as_usize)
                        .and_then(|idx| buffer_views.get(idx))
                    {
                        let off = bv.get("byteOffset").and_then(JsonVal::as_usize).unwrap_or(0);
                        let len = bv.get("byteLength").and_then(JsonVal::as_usize).unwrap_or(0);
                        if let Some((iw, ih)) = off
                            .checked_add(len)
                            .and_then(|e| bin.get(off..e))
                            .and_then(probe_image_dimensions)
                        {
                            max_tex_dim = max_tex_dim.max(iw.max(ih));
                            est_vram = est_vram.saturating_add((u64::from(iw) * u64::from(ih) * 16) / 3);
                        }
                    }
                }
            }
        } else {
            mask |= Batch3dGlbPreflightViolationMask::INVALID_GLTF_JSON;
        }
    }

    est_vram = est_vram.max(item.declared_texture_vram_bytes);
    let (bounds_min, bounds_max, ground_y_offset_m) = match bounds {
        Some((mn, mx)) => {
            if mn[1].abs() > BATCH3D_GLB_GROUND_Y_TOLERANCE_M {
                mask |= Batch3dGlbPreflightViolationMask::GROUND_Y_OFFSET;
            }
            (mn, mx, mn[1])
        }
        None => {
            mask |= Batch3dGlbPreflightViolationMask::MISSING_GEOMETRY_BOUNDS;
            ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0], 0.0)
        }
    };

    if triangle_count > budget.max_triangles {
        mask |= Batch3dGlbPreflightViolationMask::TRIANGLES_OVER_BUDGET;
    }
    if draw_call_count > budget.max_draw_calls {
        mask |= Batch3dGlbPreflightViolationMask::DRAW_CALLS_OVER_BUDGET;
    }
    if max_tex_dim > budget.max_texture_dimension {
        mask |= Batch3dGlbPreflightViolationMask::TEXTURE_DIM_OVER_BUDGET;
    }
    if est_vram > budget.max_texture_vram_bytes {
        mask |= Batch3dGlbPreflightViolationMask::TEXTURE_VRAM_OVER_BUDGET;
    }
    if material_count > budget.max_materials {
        mask |= Batch3dGlbPreflightViolationMask::MATERIALS_OVER_BUDGET;
    }

    Ok(Batch3dGlbPreflightItemResult {
        asset_id: item.asset_id.clone(),
        profile: item.profile,
        passed: mask == 0,
        violation_mask: mask,
        file_bytes,
        triangle_count,
        draw_call_count,
        material_count,
        max_texture_dimension: max_tex_dim,
        estimated_texture_vram_bytes: est_vram,
        bounds_min,
        bounds_max,
        ground_y_offset_m,
        glb_crc32,
        processing_us: u32::try_from(started.elapsed().as_micros().max(1)).unwrap_or(u32::MAX),
    })
}

fn finalize_glb_preflight_batch(
    started: Instant,
    results: Vec<Batch3dGlbPreflightItemResult>,
) -> Batch3dGlbPreflightBatchResult {
    let (mut passed_count, mut failed_count) = (0u32, 0u32);
    let mut crc_feed = Vec::with_capacity(results.len() * 8);
    for res in &results {
        if res.passed {
            passed_count = passed_count.saturating_add(1);
        } else {
            failed_count = failed_count.saturating_add(1);
        }
        crc_feed.extend_from_slice(&res.glb_crc32.to_le_bytes());
        crc_feed.extend_from_slice(&res.violation_mask.to_le_bytes());
    }
    let total_processing_us = if results.is_empty() {
        0
    } else {
        u32::try_from(started.elapsed().as_micros().max(1)).unwrap_or(u32::MAX)
    };
    Batch3dGlbPreflightBatchResult {
        passed_count,
        failed_count,
        total_processing_us,
        batch_crc32: crc32_ieee(&crc_feed),
        items: results,
    }
}

/// 단일 스레드 결정론 경로로 대량 GLB 에셋을 순차 프리플라이트 검증한다.
pub fn execute_batch3d_glb_preflight_serial(
    items: &[Batch3dGlbPreflightItem],
) -> Result<Batch3dGlbPreflightBatchResult, BridgeError> {
    if items.len() > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "한 번에 검증할 수 있는 최대 GLB 수(128)를 초과했습니다"));
    }
    let started = Instant::now();
    let mut results = Vec::with_capacity(items.len());
    for item in items {
        results.push(preflight_single_glb(item)?);
    }
    Ok(finalize_glb_preflight_batch(started, results))
}

/// 대량 GLB 에셋의 헤더·청크·정점 바운딩·바닥 접지(`groundY = 0`)·프로필 예산을 멀티코어로 일괄 검증한다.
pub fn execute_batch3d_glb_preflight(
    items: &[Batch3dGlbPreflightItem],
) -> Result<Batch3dGlbPreflightBatchResult, BridgeError> {
    if items.len() > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "한 번에 검증할 수 있는 최대 GLB 수(128)를 초과했습니다"));
    }
    let total_bytes = items
        .iter()
        .map(|item| item.glb_bytes.len())
        .fold(0usize, usize::saturating_add);
    if items.len() < 2 || (items.len() < GLB_PARALLEL_MIN_ITEMS && total_bytes < GLB_PARALLEL_MIN_TOTAL_BYTES) {
        return execute_batch3d_glb_preflight_serial(items);
    }
    let started = Instant::now();
    let results = parallel_map_deterministic(items, preflight_single_glb)?;
    Ok(finalize_glb_preflight_batch(started, results))
}

/// 셀프 테스트·단위 테스트용 최소 규격 glTF 2.0 GLB 바이트를 생성한다.
pub fn build_minimal_test_glb(min_y: f32, height: f32) -> Vec<u8> {
    let max_y = min_y + height.max(0.1);
    let verts: [[f32; 3]; 3] = [
        [-0.5, min_y, 0.0],
        [0.5, min_y, 0.0],
        [0.0, max_y, 0.0],
    ];
    let mut bin = Vec::with_capacity(36);
    for v in verts {
        for c in v {
            bin.extend_from_slice(&c.to_le_bytes());
        }
    }
    while (bin.len() & 3) != 0 {
        bin.push(0);
    }
    let mut json = format!(
        concat!(
            "{{\"asset\":{{\"version\":\"2.0\"}},\"buffers\":[{{\"byteLength\":{}}}],",
            "\"bufferViews\":[{{\"buffer\":0,\"byteOffset\":0,\"byteLength\":36}}],",
            "\"accessors\":[{{\"bufferView\":0,\"componentType\":5126,\"count\":3,\"type\":\"VEC3\",",
            "\"min\":[-0.5,{:.4},0.0],\"max\":[0.5,{:.4},0.0]}}],",
            "\"materials\":[{{\"name\":\"base\"}}],",
            "\"meshes\":[{{\"primitives\":[{{\"attributes\":{{\"POSITION\":0}},\"mode\":4}}]}}]}}"
        ),
        bin.len(),
        min_y,
        max_y,
    )
    .into_bytes();
    while (json.len() & 3) != 0 {
        json.push(b' ');
    }
    let total_len = 12 + 8 + json.len() + 8 + bin.len();
    let mut glb = Vec::with_capacity(total_len);
    glb.extend_from_slice(&GLB_MAGIC.to_le_bytes());
    glb.extend_from_slice(&2u32.to_le_bytes());
    glb.extend_from_slice(&(total_len as u32).to_le_bytes());
    glb.extend_from_slice(&(json.len() as u32).to_le_bytes());
    glb.extend_from_slice(&GLB_CHUNK_JSON.to_le_bytes());
    glb.extend_from_slice(&json);
    glb.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    glb.extend_from_slice(&GLB_CHUNK_BIN.to_le_bytes());
    glb.extend_from_slice(&bin);
    glb
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene3d_batch_pipeline::Batch3dGlbPreflightProfile;

    fn build_mixed_glb_batch(count: usize) -> Vec<Batch3dGlbPreflightItem> {
        (0..count)
            .map(|idx| match idx % 4 {
                0 => Batch3dGlbPreflightItem {
                    asset_id: format!("hero-grounded-{idx:02}"),
                    profile: Batch3dGlbPreflightProfile::DesktopHero,
                    declared_max_texture_dim: 2_048,
                    declared_texture_vram_bytes: 32 * 1024 * 1024,
                    glb_bytes: build_minimal_test_glb(0.0, 1.7 + (idx as f32) * 0.05),
                },
                1 => Batch3dGlbPreflightItem {
                    asset_id: format!("mobile-floating-{idx:02}"),
                    profile: Batch3dGlbPreflightProfile::MobileHero,
                    declared_max_texture_dim: 1_024,
                    declared_texture_vram_bytes: 16 * 1024 * 1024,
                    glb_bytes: build_minimal_test_glb(0.12 + (idx as f32) * 0.01, 1.1),
                },
                2 => Batch3dGlbPreflightItem {
                    asset_id: format!("cluster-over-tex-{idx:02}"),
                    profile: Batch3dGlbPreflightProfile::WebtoonSceneCluster,
                    declared_max_texture_dim: 4_096,
                    declared_texture_vram_bytes: 64 * 1024 * 1024,
                    glb_bytes: build_minimal_test_glb(0.0, 1.4),
                },
                _ => Batch3dGlbPreflightItem {
                    asset_id: format!("corrupt-header-{idx:02}"),
                    profile: Batch3dGlbPreflightProfile::DesktopHero,
                    declared_max_texture_dim: 0,
                    declared_texture_vram_bytes: 0,
                    glb_bytes: format!("BROKEN_GLB_{idx:02}").into_bytes(),
                },
            })
            .collect()
    }

    #[test]
    fn multicore_glb_preflight_matches_serial_bit_for_bit_across_mixed_profiles() {
        let items = build_mixed_glb_batch(24);
        let serial = execute_batch3d_glb_preflight_serial(&items).expect("단일 스레드 GLB 프리플라이트");
        let parallel = execute_batch3d_glb_preflight(&items).expect("멀티코어 GLB 프리플라이트");

        assert_eq!(parallel.passed_count, 6);
        assert_eq!(parallel.failed_count, 18);
        assert_eq!(parallel.passed_count, serial.passed_count);
        assert_eq!(parallel.failed_count, serial.failed_count);
        assert_eq!(parallel.batch_crc32, serial.batch_crc32);
        assert_eq!(parallel.items.len(), serial.items.len());
        for (a, b) in serial.items.iter().zip(parallel.items.iter()) {
            assert_eq!(a.asset_id, b.asset_id);
            assert_eq!(a.profile, b.profile);
            assert_eq!(a.passed, b.passed);
            assert_eq!(a.violation_mask, b.violation_mask);
            assert_eq!(a.file_bytes, b.file_bytes);
            assert_eq!(a.triangle_count, b.triangle_count);
            assert_eq!(a.draw_call_count, b.draw_call_count);
            assert_eq!(a.material_count, b.material_count);
            assert_eq!(a.max_texture_dimension, b.max_texture_dimension);
            assert_eq!(a.estimated_texture_vram_bytes, b.estimated_texture_vram_bytes);
            assert_eq!(a.bounds_min, b.bounds_min);
            assert_eq!(a.bounds_max, b.bounds_max);
            assert_eq!(a.ground_y_offset_m, b.ground_y_offset_m);
            assert_eq!(a.glb_crc32, b.glb_crc32);
        }
    }

    #[test]
    fn multicore_glb_preflight_returns_identical_error_as_serial() {
        let mut items = build_mixed_glb_batch(12);
        items[5].asset_id.clear();
        items[10].asset_id = "x".repeat(300);

        let serial_err = execute_batch3d_glb_preflight_serial(&items).expect_err("단일 스레드 오류");
        let parallel_err = execute_batch3d_glb_preflight(&items).expect_err("멀티코어 오류");
        assert_eq!(parallel_err, serial_err);
    }
}
