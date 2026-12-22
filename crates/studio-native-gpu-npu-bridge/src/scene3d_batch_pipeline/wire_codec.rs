//! 3D 배치 파이프라인 전용 리틀 엔디언 바이너리 코덱 및 데몬 왕복 셀프 테스트.

#![deny(unsafe_code)]

use crate::ipc_protocol::{
    decode_ipc_packet, encode_ipc_packet, IpcFramePacket, IpcPacketKind, SharedMemoryHandleMeta,
    IPC_PROTOCOL_VERSION,
};
use crate::vendors::GpuVendor;
use crate::BridgeError;

use super::{
    bad_payload, build_minimal_test_glb, validate_lt_shot_input, Batch3dGlbPreflightBatchResult,
    Batch3dGlbPreflightItem, Batch3dGlbPreflightItemResult, Batch3dGlbPreflightProfile,
    Batch3dGlbPreflightViolationMask, Batch3dLtBakeBatchResult, Batch3dLtShotInput,
    Batch3dLtShotOutput, Batch3dLtToneMode, BATCH3D_GLB_REQUEST_MAGIC, BATCH3D_GLB_RESPONSE_MAGIC,
    BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA, BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA,
    BATCH3D_LT_REQUEST_MAGIC, BATCH3D_LT_RESPONSE_MAGIC, BATCH3D_MAX_GLB_ITEMS,
    BATCH3D_MAX_LT_SHOTS, BATCH3D_MAX_LT_SHOT_PIXELS, BATCH3D_PAYLOAD_VERSION,
};

struct PayloadCursor<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> PayloadCursor<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, pos: 0 }
    }

    fn read_slice(&mut self, len: usize, field: &'static str) -> Result<&'a [u8], BridgeError> {
        let end = self
            .pos
            .checked_add(len)
            .ok_or_else(|| bad_payload(field, "길이 계산 오버플로"))?;
        let slice = self
            .bytes
            .get(self.pos..end)
            .ok_or_else(|| bad_payload(field, "페이로드 바이트가 부족합니다"))?;
        self.pos = end;
        Ok(slice)
    }

    fn read_u8(&mut self, field: &'static str) -> Result<u8, BridgeError> {
        Ok(self.read_slice(1, field)?[0])
    }

    fn read_u16(&mut self, field: &'static str) -> Result<u16, BridgeError> {
        let b = self.read_slice(2, field)?;
        Ok(u16::from_le_bytes([b[0], b[1]]))
    }

    fn read_u32(&mut self, field: &'static str) -> Result<u32, BridgeError> {
        let b = self.read_slice(4, field)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_u64(&mut self, field: &'static str) -> Result<u64, BridgeError> {
        let b = self.read_slice(8, field)?;
        Ok(u64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_f32(&mut self, field: &'static str) -> Result<f32, BridgeError> {
        let v = f32::from_bits(self.read_u32(field)?);
        if !v.is_finite() {
            return Err(bad_payload(field, "유한하지 않은 f32 값입니다"));
        }
        Ok(v)
    }

    fn read_str(&mut self, max_len: usize, field: &'static str) -> Result<String, BridgeError> {
        let len = usize::from(self.read_u16(field)?);
        if len > max_len {
            return Err(bad_payload(field, "문자열 길이가 허용 상한을 초과했습니다"));
        }
        let slice = self.read_slice(len, field)?;
        std::str::from_utf8(slice)
            .map(String::from)
            .map_err(|_| bad_payload(field, "유효한 UTF-8 문자열이 아닙니다"))
    }

    fn expect_eof(&self) -> Result<(), BridgeError> {
        if self.pos != self.bytes.len() {
            return Err(bad_payload("trailing", "페이로드 끝에 미소비 바이트가 남아 있습니다"));
        }
        Ok(())
    }
}

pub fn encode_batch3d_lt_bake_request(shots: &[Batch3dLtShotInput]) -> Result<Vec<u8>, BridgeError> {
    if shots.len() > BATCH3D_MAX_LT_SHOTS {
        return Err(bad_payload("shot_count", "최대 샷 수(64) 초과"));
    }
    let mut out = Vec::new();
    out.extend_from_slice(&BATCH3D_LT_REQUEST_MAGIC);
    out.extend_from_slice(&BATCH3D_PAYLOAD_VERSION.to_le_bytes());
    out.extend_from_slice(&(shots.len() as u16).to_le_bytes());
    for shot in shots {
        let _ = validate_lt_shot_input(shot)?;
        out.extend_from_slice(&(shot.shot_id.len() as u16).to_le_bytes());
        out.extend_from_slice(shot.shot_id.as_bytes());
        out.extend_from_slice(&shot.width.to_le_bytes());
        out.extend_from_slice(&shot.height.to_le_bytes());
        out.extend_from_slice(&shot.window_x.to_le_bytes());
        out.extend_from_slice(&shot.window_y.to_le_bytes());
        out.extend_from_slice(&shot.depth_threshold.to_le_bytes());
        out.extend_from_slice(&shot.crease_angle_deg.to_le_bytes());
        out.extend_from_slice(&shot.line_strength.to_le_bytes());
        out.extend_from_slice(&shot.tone_frequency.to_le_bytes());
        out.extend_from_slice(&shot.tone_angle_deg.to_le_bytes());
        out.push(u8::from(shot.hidden_line_removal));
        out.push(shot.tone_mode.to_wire_id());
        out.push(shot.tone_levels);
        out.push(shot.tone_opacity_u8);
        out.extend_from_slice(&shot.ink_color_rgb);
        out.push(shot.output_flags);
        out.extend_from_slice(&shot.color_rgba);
        for &d in &shot.depth_f32 {
            out.extend_from_slice(&d.to_le_bytes());
        }
        out.extend_from_slice(&shot.normal_rgba);
    }
    Ok(out)
}

pub fn decode_batch3d_lt_bake_request(bytes: &[u8]) -> Result<Vec<Batch3dLtShotInput>, BridgeError> {
    let mut cur = PayloadCursor::new(bytes);
    if cur.read_slice(4, "magic")? != BATCH3D_LT_REQUEST_MAGIC {
        return Err(bad_payload("magic", "B3LT 매직 바이트 불일치"));
    }
    if cur.read_u16("version")? != BATCH3D_PAYLOAD_VERSION {
        return Err(bad_payload("version", "지원하지 않는 B3LT 페이로드 버전"));
    }
    let count = usize::from(cur.read_u16("shot_count")?);
    if count > BATCH3D_MAX_LT_SHOTS {
        return Err(bad_payload("shot_count", "최대 샷 수(64) 초과"));
    }
    let mut shots = Vec::with_capacity(count);
    for _ in 0..count {
        let shot_id = cur.read_str(128, "shot_id")?;
        let width = cur.read_u32("width")?;
        let height = cur.read_u32("height")?;
        let pixels = (width as usize)
            .checked_mul(height as usize)
            .filter(|&n| n > 0 && n <= BATCH3D_MAX_LT_SHOT_PIXELS)
            .ok_or_else(|| bad_payload("dimensions", "유효하지 않은 타일 크기"))?;
        let window_x = cur.read_u32("window_x")?;
        let window_y = cur.read_u32("window_y")?;
        let depth_threshold = cur.read_f32("depth_threshold")?;
        let crease_angle_deg = cur.read_f32("crease_angle_deg")?;
        let line_strength = cur.read_f32("line_strength")?;
        let tone_frequency = cur.read_f32("tone_frequency")?;
        let tone_angle_deg = cur.read_f32("tone_angle_deg")?;
        let hlr = cur.read_u8("hidden_line_removal")?;
        if hlr > 1 {
            return Err(bad_payload("hidden_line_removal", "0 또는 1이어야 합니다"));
        }
        let tone_mode = Batch3dLtToneMode::from_wire_id(cur.read_u8("tone_mode")?)
            .ok_or_else(|| bad_payload("tone_mode", "알 수 없는 톤 모드 ID"))?;
        let tone_levels = cur.read_u8("tone_levels")?;
        let tone_opacity_u8 = cur.read_u8("tone_opacity_u8")?;
        let rgb = cur.read_slice(3, "ink_color_rgb")?;
        let output_flags = cur.read_u8("output_flags")?;
        let rgba_len = pixels * 4;
        let color_rgba = cur.read_slice(rgba_len, "color_rgba")?.to_vec();
        let depth_bytes = cur.read_slice(rgba_len, "depth_f32")?;
        let mut depth_f32 = Vec::with_capacity(pixels);
        for chunk in depth_bytes.chunks_exact(4) {
            let d = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            if !d.is_finite() {
                return Err(bad_payload("depth_f32", "유한하지 않은 깊이 값"));
            }
            depth_f32.push(d);
        }
        let normal_rgba = cur.read_slice(rgba_len, "normal_rgba")?.to_vec();
        let shot = Batch3dLtShotInput {
            shot_id,
            width,
            height,
            window_x,
            window_y,
            depth_threshold,
            crease_angle_deg,
            line_strength,
            hidden_line_removal: hlr == 1,
            tone_mode,
            tone_levels,
            tone_opacity_u8,
            tone_frequency,
            tone_angle_deg,
            ink_color_rgb: [rgb[0], rgb[1], rgb[2]],
            output_flags,
            color_rgba,
            depth_f32,
            normal_rgba,
        };
        let _ = validate_lt_shot_input(&shot)?;
        shots.push(shot);
    }
    cur.expect_eof()?;
    Ok(shots)
}

pub fn encode_batch3d_lt_bake_response(
    result: &Batch3dLtBakeBatchResult,
) -> Result<Vec<u8>, BridgeError> {
    if result.shots.len() > BATCH3D_MAX_LT_SHOTS {
        return Err(bad_payload("shot_count", "최대 응답 샷 수 초과"));
    }
    let backend_bytes = result.simd_backend.as_bytes();
    let backend_len = u16::try_from(backend_bytes.len())
        .map_err(|_| bad_payload("simd_backend", "simd_backend 길이 초과"))?;
    let mut out = Vec::new();
    out.extend_from_slice(&BATCH3D_LT_RESPONSE_MAGIC);
    out.extend_from_slice(&BATCH3D_PAYLOAD_VERSION.to_le_bytes());
    out.extend_from_slice(&(result.shots.len() as u16).to_le_bytes());
    out.extend_from_slice(&result.total_processing_us.to_le_bytes());
    out.extend_from_slice(&result.total_active_ink_pixels.to_le_bytes());
    out.extend_from_slice(&result.batch_crc32.to_le_bytes());
    out.extend_from_slice(&backend_len.to_le_bytes());
    out.extend_from_slice(backend_bytes);
    for shot in &result.shots {
        let id_len = u16::try_from(shot.shot_id.len())
            .map_err(|_| bad_payload("shot_id", "shot_id 길이 초과"))?;
        out.extend_from_slice(&id_len.to_le_bytes());
        out.extend_from_slice(shot.shot_id.as_bytes());
        out.extend_from_slice(&shot.width.to_le_bytes());
        out.extend_from_slice(&shot.height.to_le_bytes());
        out.extend_from_slice(&shot.processing_us.to_le_bytes());
        out.extend_from_slice(&shot.active_ink_pixels.to_le_bytes());
        out.extend_from_slice(&shot.silhouette_pixels.to_le_bytes());
        out.extend_from_slice(&shot.crease_pixels.to_le_bytes());
        out.extend_from_slice(&shot.line_layer_crc32.to_le_bytes());
        out.extend_from_slice(&shot.tone_layer_crc32.to_le_bytes());
        out.extend_from_slice(&shot.composite_crc32.to_le_bytes());
        for buf in [&shot.composite_rgba, &shot.line_rgba, &shot.tone_rgba] {
            let blen = u32::try_from(buf.len())
                .map_err(|_| bad_payload("output_rgba", "출력 RGBA 크기 u32 초과"))?;
            out.extend_from_slice(&blen.to_le_bytes());
            out.extend_from_slice(buf);
        }
    }
    Ok(out)
}

pub fn decode_batch3d_lt_bake_response(
    bytes: &[u8],
) -> Result<Batch3dLtBakeBatchResult, BridgeError> {
    let mut cur = PayloadCursor::new(bytes);
    if cur.read_slice(4, "magic")? != BATCH3D_LT_RESPONSE_MAGIC {
        return Err(bad_payload("magic", "R3LT 매직 바이트 불일치"));
    }
    if cur.read_u16("version")? != BATCH3D_PAYLOAD_VERSION {
        return Err(bad_payload("version", "지원하지 않는 R3LT 페이로드 버전"));
    }
    let count = usize::from(cur.read_u16("shot_count")?);
    if count > BATCH3D_MAX_LT_SHOTS {
        return Err(bad_payload("shot_count", "최대 샷 수(64) 초과"));
    }
    let total_processing_us = cur.read_u32("total_processing_us")?;
    let total_active_ink_pixels = cur.read_u32("total_active_ink_pixels")?;
    let batch_crc32 = cur.read_u32("batch_crc32")?;
    let simd_backend = cur.read_str(64, "simd_backend")?;
    let mut shots = Vec::with_capacity(count);
    for _ in 0..count {
        let shot_id = cur.read_str(128, "shot_id")?;
        let width = cur.read_u32("width")?;
        let height = cur.read_u32("height")?;
        let processing_us = cur.read_u32("processing_us")?;
        let active_ink_pixels = cur.read_u32("active_ink_pixels")?;
        let silhouette_pixels = cur.read_u32("silhouette_pixels")?;
        let crease_pixels = cur.read_u32("crease_pixels")?;
        let line_layer_crc32 = cur.read_u32("line_layer_crc32")?;
        let tone_layer_crc32 = cur.read_u32("tone_layer_crc32")?;
        let composite_crc32 = cur.read_u32("composite_crc32")?;
        let comp_len = cur.read_u32("composite_len")? as usize;
        let composite_rgba = cur.read_slice(comp_len, "composite_rgba")?.to_vec();
        let line_len = cur.read_u32("line_len")? as usize;
        let line_rgba = cur.read_slice(line_len, "line_rgba")?.to_vec();
        let tone_len = cur.read_u32("tone_len")? as usize;
        let tone_rgba = cur.read_slice(tone_len, "tone_rgba")?.to_vec();
        shots.push(Batch3dLtShotOutput {
            shot_id,
            width,
            height,
            processing_us,
            active_ink_pixels,
            silhouette_pixels,
            crease_pixels,
            line_layer_crc32,
            tone_layer_crc32,
            composite_crc32,
            composite_rgba,
            line_rgba,
            tone_rgba,
        });
    }
    cur.expect_eof()?;
    Ok(Batch3dLtBakeBatchResult {
        simd_backend,
        total_processing_us,
        total_active_ink_pixels,
        batch_crc32,
        shots,
    })
}

pub fn encode_batch3d_glb_preflight_request(
    items: &[Batch3dGlbPreflightItem],
) -> Result<Vec<u8>, BridgeError> {
    if items.len() > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "최대 GLB 수(128) 초과"));
    }
    let mut out = Vec::new();
    out.extend_from_slice(&BATCH3D_GLB_REQUEST_MAGIC);
    out.extend_from_slice(&BATCH3D_PAYLOAD_VERSION.to_le_bytes());
    out.extend_from_slice(&(items.len() as u16).to_le_bytes());
    for item in items {
        if item.asset_id.is_empty() || item.asset_id.len() > 256 {
            return Err(bad_payload("asset_id", "asset_id는 1..=256 바이트여야 합니다"));
        }
        let glb_len = u32::try_from(item.glb_bytes.len())
            .map_err(|_| bad_payload("glb_bytes", "GLB 바이트 길이 u32 초과"))?;
        out.extend_from_slice(&(item.asset_id.len() as u16).to_le_bytes());
        out.extend_from_slice(item.asset_id.as_bytes());
        out.push(item.profile.to_wire_id());
        out.extend_from_slice(&[0u8; 3]);
        out.extend_from_slice(&item.declared_max_texture_dim.to_le_bytes());
        out.extend_from_slice(&item.declared_texture_vram_bytes.to_le_bytes());
        out.extend_from_slice(&glb_len.to_le_bytes());
        out.extend_from_slice(&item.glb_bytes);
    }
    Ok(out)
}

pub fn decode_batch3d_glb_preflight_request(
    bytes: &[u8],
) -> Result<Vec<Batch3dGlbPreflightItem>, BridgeError> {
    let mut cur = PayloadCursor::new(bytes);
    if cur.read_slice(4, "magic")? != BATCH3D_GLB_REQUEST_MAGIC {
        return Err(bad_payload("magic", "B3GP 매직 바이트 불일치"));
    }
    if cur.read_u16("version")? != BATCH3D_PAYLOAD_VERSION {
        return Err(bad_payload("version", "지원하지 않는 B3GP 페이로드 버전"));
    }
    let count = usize::from(cur.read_u16("item_count")?);
    if count > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "최대 GLB 수(128) 초과"));
    }
    let mut items = Vec::with_capacity(count);
    for _ in 0..count {
        let asset_id = cur.read_str(256, "asset_id")?;
        if asset_id.is_empty() {
            return Err(bad_payload("asset_id", "asset_id는 비어 있을 수 없습니다"));
        }
        let profile = Batch3dGlbPreflightProfile::from_wire_id(cur.read_u8("profile")?)
            .ok_or_else(|| bad_payload("profile", "알 수 없는 GLB 프로필 ID"))?;
        let _ = cur.read_slice(3, "reserved")?;
        let declared_max_texture_dim = cur.read_u32("declared_max_texture_dim")?;
        let declared_texture_vram_bytes = cur.read_u64("declared_texture_vram_bytes")?;
        let glb_len = cur.read_u32("glb_len")? as usize;
        let glb_bytes = cur.read_slice(glb_len, "glb_bytes")?.to_vec();
        items.push(Batch3dGlbPreflightItem {
            asset_id,
            profile,
            declared_max_texture_dim,
            declared_texture_vram_bytes,
            glb_bytes,
        });
    }
    cur.expect_eof()?;
    Ok(items)
}

pub fn encode_batch3d_glb_preflight_response(
    result: &Batch3dGlbPreflightBatchResult,
) -> Result<Vec<u8>, BridgeError> {
    if result.items.len() > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "최대 응답 GLB 수 초과"));
    }
    let mut out = Vec::new();
    out.extend_from_slice(&BATCH3D_GLB_RESPONSE_MAGIC);
    out.extend_from_slice(&BATCH3D_PAYLOAD_VERSION.to_le_bytes());
    out.extend_from_slice(&(result.items.len() as u16).to_le_bytes());
    out.extend_from_slice(&result.passed_count.to_le_bytes());
    out.extend_from_slice(&result.failed_count.to_le_bytes());
    out.extend_from_slice(&result.total_processing_us.to_le_bytes());
    out.extend_from_slice(&result.batch_crc32.to_le_bytes());
    for item in &result.items {
        let id_len = u16::try_from(item.asset_id.len())
            .map_err(|_| bad_payload("asset_id", "asset_id 길이 초과"))?;
        out.extend_from_slice(&id_len.to_le_bytes());
        out.extend_from_slice(item.asset_id.as_bytes());
        out.push(item.profile.to_wire_id());
        out.push(u8::from(item.passed));
        out.extend_from_slice(&[0u8; 2]);
        out.extend_from_slice(&item.violation_mask.to_le_bytes());
        out.extend_from_slice(&item.file_bytes.to_le_bytes());
        out.extend_from_slice(&item.triangle_count.to_le_bytes());
        out.extend_from_slice(&item.draw_call_count.to_le_bytes());
        out.extend_from_slice(&item.material_count.to_le_bytes());
        out.extend_from_slice(&item.max_texture_dimension.to_le_bytes());
        out.extend_from_slice(&item.estimated_texture_vram_bytes.to_le_bytes());
        for v in item.bounds_min {
            out.extend_from_slice(&v.to_le_bytes());
        }
        for v in item.bounds_max {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.extend_from_slice(&item.ground_y_offset_m.to_le_bytes());
        out.extend_from_slice(&item.glb_crc32.to_le_bytes());
        out.extend_from_slice(&item.processing_us.to_le_bytes());
    }
    Ok(out)
}

pub fn decode_batch3d_glb_preflight_response(
    bytes: &[u8],
) -> Result<Batch3dGlbPreflightBatchResult, BridgeError> {
    let mut cur = PayloadCursor::new(bytes);
    if cur.read_slice(4, "magic")? != BATCH3D_GLB_RESPONSE_MAGIC {
        return Err(bad_payload("magic", "R3GP 매직 바이트 불일치"));
    }
    if cur.read_u16("version")? != BATCH3D_PAYLOAD_VERSION {
        return Err(bad_payload("version", "지원하지 않는 R3GP 페이로드 버전"));
    }
    let count = usize::from(cur.read_u16("item_count")?);
    if count > BATCH3D_MAX_GLB_ITEMS {
        return Err(bad_payload("item_count", "최대 GLB 수(128) 초과"));
    }
    let passed_count = cur.read_u32("passed_count")?;
    let failed_count = cur.read_u32("failed_count")?;
    let total_processing_us = cur.read_u32("total_processing_us")?;
    let batch_crc32 = cur.read_u32("batch_crc32")?;
    let mut items = Vec::with_capacity(count);
    for _ in 0..count {
        let asset_id = cur.read_str(256, "asset_id")?;
        let profile = Batch3dGlbPreflightProfile::from_wire_id(cur.read_u8("profile")?)
            .ok_or_else(|| bad_payload("profile", "알 수 없는 GLB 프로필 ID"))?;
        let passed = cur.read_u8("passed")?;
        if passed > 1 {
            return Err(bad_payload("passed", "0 또는 1이어야 합니다"));
        }
        let _ = cur.read_slice(2, "reserved")?;
        let violation_mask = cur.read_u32("violation_mask")?;
        let file_bytes = cur.read_u32("file_bytes")?;
        let triangle_count = cur.read_u32("triangle_count")?;
        let draw_call_count = cur.read_u32("draw_call_count")?;
        let material_count = cur.read_u32("material_count")?;
        let max_texture_dimension = cur.read_u32("max_texture_dimension")?;
        let estimated_texture_vram_bytes = cur.read_u64("estimated_texture_vram_bytes")?;
        let bounds_min = [
            cur.read_f32("bounds_min_x")?,
            cur.read_f32("bounds_min_y")?,
            cur.read_f32("bounds_min_z")?,
        ];
        let bounds_max = [
            cur.read_f32("bounds_max_x")?,
            cur.read_f32("bounds_max_y")?,
            cur.read_f32("bounds_max_z")?,
        ];
        let ground_y_offset_m = cur.read_f32("ground_y_offset_m")?;
        let glb_crc32 = cur.read_u32("glb_crc32")?;
        let processing_us = cur.read_u32("processing_us")?;
        items.push(Batch3dGlbPreflightItemResult {
            asset_id,
            profile,
            passed: passed == 1,
            violation_mask,
            file_bytes,
            triangle_count,
            draw_call_count,
            material_count,
            max_texture_dimension,
            estimated_texture_vram_bytes,
            bounds_min,
            bounds_max,
            ground_y_offset_m,
            glb_crc32,
            processing_us,
        });
    }
    cur.expect_eof()?;
    Ok(Batch3dGlbPreflightBatchResult {
        passed_count,
        failed_count,
        total_processing_us,
        batch_crc32,
        items,
    })
}

fn build_self_test_lt_shot(shot_id: &str, tone_mode: Batch3dLtToneMode) -> Batch3dLtShotInput {
    let (w, h) = (16usize, 16usize);
    let mut color = vec![0u8; w * h * 4];
    let mut depth = vec![0.92f32; w * h];
    let mut normal = vec![0u8; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            let off = idx * 4;
            let in_fg = (3..13).contains(&x) && (3..13).contains(&y);
            color[off] = if in_fg { 220 } else { 150 };
            color[off + 1] = if in_fg { 180 } else { 165 };
            color[off + 2] = if in_fg { 140 } else { 190 };
            color[off + 3] = 255;
            depth[idx] = if in_fg { 0.28 } else { 0.92 };
            if in_fg && x >= 8 {
                normal[off..off + 4].copy_from_slice(&[255, 128, 128, 255]);
            } else {
                normal[off..off + 4].copy_from_slice(&[128, 128, 255, 255]);
            }
        }
    }
    Batch3dLtShotInput {
        shot_id: String::from(shot_id),
        width: w as u32,
        height: h as u32,
        window_x: 0,
        window_y: 0,
        depth_threshold: 0.05,
        crease_angle_deg: 35.0,
        line_strength: 1.0,
        hidden_line_removal: true,
        tone_mode,
        tone_levels: 4,
        tone_opacity_u8: 204,
        tone_frequency: 12.0,
        tone_angle_deg: 45.0,
        ink_color_rgb: [18, 22, 30],
        output_flags: BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA | BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA,
        color_rgba: color,
        depth_f32: depth,
        normal_rgba: normal,
    }
}

/// 데몬 `--batch3d-self-test` 왕복 검증을 수행하고 JSON 요약을 반환한다.
pub fn run_batch3d_ipc_self_test_json<F>(mut dispatch_raw: F) -> Result<String, BridgeError>
where
    F: FnMut(&[u8]) -> Vec<u8>,
{
    let lt_shots = vec![
        build_self_test_lt_shot("shot-close-cel", Batch3dLtToneMode::Cel),
        build_self_test_lt_shot("shot-wide-tone", Batch3dLtToneMode::Screentone),
    ];
    let lt_req_pkt = encode_ipc_packet(&IpcFramePacket {
        version: IPC_PROTOCOL_VERSION,
        kind: IpcPacketKind::Batch3dLtBakeRequest,
        vendor: GpuVendor::WebGpuFallback,
        sequence: 1,
        shm: SharedMemoryHandleMeta::default(),
        flags: 0,
        frame_budget_us: 16_666,
        actual_latency_us: 0,
        payload: encode_batch3d_lt_bake_request(&lt_shots)?,
    })?;
    let lt_resp_raw = dispatch_raw(&lt_req_pkt);
    let lt_resp_pkt = decode_ipc_packet(&lt_resp_raw)?;
    if lt_resp_pkt.kind != IpcPacketKind::Batch3dLtBakeResponse || lt_resp_pkt.sequence != 1 {
        return Err(bad_payload("lt_self_test", "LT 베이크 응답 패킷 종류/시퀀스 불일치"));
    }
    let lt_res = decode_batch3d_lt_bake_response(&lt_resp_pkt.payload)?;
    if lt_res.shots.len() != 2 || lt_res.total_active_ink_pixels == 0 {
        return Err(bad_payload("lt_self_test", "LT 베이크 결과 픽셀/샷 수 검증 실패"));
    }

    let glb_items = vec![
        Batch3dGlbPreflightItem {
            asset_id: String::from("hero-grounded"),
            profile: Batch3dGlbPreflightProfile::DesktopHero,
            declared_max_texture_dim: 2_048,
            declared_texture_vram_bytes: 32 * 1024 * 1024,
            glb_bytes: build_minimal_test_glb(0.0, 1.72),
        },
        Batch3dGlbPreflightItem {
            asset_id: String::from("prop-floating"),
            profile: Batch3dGlbPreflightProfile::MobileHero,
            declared_max_texture_dim: 1_024,
            declared_texture_vram_bytes: 8 * 1024 * 1024,
            glb_bytes: build_minimal_test_glb(0.25, 1.0),
        },
    ];
    let glb_req_pkt = encode_ipc_packet(&IpcFramePacket {
        version: IPC_PROTOCOL_VERSION,
        kind: IpcPacketKind::Batch3dGlbPreflightRequest,
        vendor: GpuVendor::WebGpuFallback,
        sequence: 2,
        shm: SharedMemoryHandleMeta::default(),
        flags: 0,
        frame_budget_us: 16_666,
        actual_latency_us: 0,
        payload: encode_batch3d_glb_preflight_request(&glb_items)?,
    })?;
    let glb_resp_raw = dispatch_raw(&glb_req_pkt);
    let glb_resp_pkt = decode_ipc_packet(&glb_resp_raw)?;
    if glb_resp_pkt.kind != IpcPacketKind::Batch3dGlbPreflightResponse || glb_resp_pkt.sequence != 2 {
        return Err(bad_payload("glb_self_test", "GLB 프리플라이트 응답 패킷 종류/시퀀스 불일치"));
    }
    let glb_res = decode_batch3d_glb_preflight_response(&glb_resp_pkt.payload)?;
    if glb_res.passed_count != 1 || glb_res.failed_count != 1 {
        return Err(bad_payload("glb_self_test", "GLB 프리플라이트 통과/실패 판정 불일치"));
    }
    if (glb_res.items[1].violation_mask & Batch3dGlbPreflightViolationMask::GROUND_Y_OFFSET) == 0 {
        return Err(bad_payload("glb_self_test", "부유 GLB의 바닥 접지 위반이 검출되지 않았습니다"));
    }

    Ok(format!(
        concat!(
            "{{\"ok\":true,\"protocol_version\":{},\"simd_backend\":\"{}\",",
            "\"lt_bake\":{{\"shot_count\":{},\"total_processing_us\":{},\"total_active_ink_pixels\":{},",
            "\"batch_crc32\":{},\"request_packet_bytes\":{},\"response_packet_bytes\":{}}},",
            "\"glb_preflight\":{{\"item_count\":{},\"passed_count\":{},\"failed_count\":{},",
            "\"total_processing_us\":{},\"batch_crc32\":{},\"request_packet_bytes\":{},\"response_packet_bytes\":{}}}}}"
        ),
        IPC_PROTOCOL_VERSION,
        lt_res.simd_backend,
        lt_res.shots.len(),
        lt_res.total_processing_us,
        lt_res.total_active_ink_pixels,
        lt_res.batch_crc32,
        lt_req_pkt.len(),
        lt_resp_raw.len(),
        glb_res.items.len(),
        glb_res.passed_count,
        glb_res.failed_count,
        glb_res.total_processing_us,
        glb_res.batch_crc32,
        glb_req_pkt.len(),
        glb_resp_raw.len(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc_protocol::crc32_ieee;
    use crate::scene3d_batch_pipeline::{execute_batch3d_glb_preflight, execute_batch3d_lt_bake};

    #[test]
    fn batch3d_lt_bake_extracts_hlr_silhouettes_normal_creases_and_roundtrips_wire_payload() {
        let shot_hlr = build_self_test_lt_shot("cut-hlr", Batch3dLtToneMode::Cel);
        let mut shot_no_hlr = shot_hlr.clone();
        shot_no_hlr.shot_id = String::from("cut-no-hlr");
        shot_no_hlr.hidden_line_removal = false;
        shot_no_hlr.tone_mode = Batch3dLtToneMode::Screentone;

        let encoded_req = encode_batch3d_lt_bake_request(&[shot_hlr, shot_no_hlr]).expect("요청 인코딩");
        let decoded_req = decode_batch3d_lt_bake_request(&encoded_req).expect("요청 디코딩");
        assert_eq!(decoded_req.len(), 2);

        let result = execute_batch3d_lt_bake(&decoded_req).expect("LT 배치 실행");
        assert_eq!(result.shots.len(), 2);
        assert!(result.shots[0].silhouette_pixels > 0);
        assert!(result.shots[0].crease_pixels > 0);
        assert!(result.shots[0].silhouette_pixels < result.shots[1].silhouette_pixels);
        assert_eq!(result.shots[0].composite_rgba.len(), 16 * 16 * 4);
        assert_eq!(crc32_ieee(&result.shots[0].composite_rgba), result.shots[0].composite_crc32);

        let encoded_resp = encode_batch3d_lt_bake_response(&result).expect("응답 인코딩");
        let decoded_resp = decode_batch3d_lt_bake_response(&encoded_resp).expect("응답 디코딩");
        assert_eq!(decoded_resp, result);
    }

    #[test]
    fn batch3d_glb_preflight_validates_grounding_profiles_and_corrupted_headers() {
        let items = vec![
            Batch3dGlbPreflightItem {
                asset_id: String::from("ok-desktop"),
                profile: Batch3dGlbPreflightProfile::DesktopHero,
                declared_max_texture_dim: 4_096,
                declared_texture_vram_bytes: 256 * 1024 * 1024,
                glb_bytes: build_minimal_test_glb(0.0005, 1.8),
            },
            Batch3dGlbPreflightItem {
                asset_id: String::from("bad-ground-and-tex"),
                profile: Batch3dGlbPreflightProfile::WebtoonSceneCluster,
                declared_max_texture_dim: 2_048,
                declared_texture_vram_bytes: 64 * 1024 * 1024,
                glb_bytes: build_minimal_test_glb(0.05, 1.2),
            },
            Batch3dGlbPreflightItem {
                asset_id: String::from("corrupt-glb"),
                profile: Batch3dGlbPreflightProfile::MobileHero,
                declared_max_texture_dim: 0,
                declared_texture_vram_bytes: 0,
                glb_bytes: b"NOT_A_GLB_FILE".to_vec(),
            },
        ];

        let req_bytes = encode_batch3d_glb_preflight_request(&items).expect("GLB 요청 인코딩");
        let decoded_items = decode_batch3d_glb_preflight_request(&req_bytes).expect("GLB 요청 디코딩");
        assert_eq!(decoded_items, items);

        let res = execute_batch3d_glb_preflight(&decoded_items).expect("GLB 프리플라이트 실행");
        assert_eq!(res.passed_count, 1);
        assert_eq!(res.failed_count, 2);
        assert!(res.items[0].passed);
        assert_eq!(res.items[0].triangle_count, 1);
        assert_eq!(res.items[0].draw_call_count, 1);
        assert_ne!(res.items[1].violation_mask & Batch3dGlbPreflightViolationMask::GROUND_Y_OFFSET, 0);
        assert_ne!(res.items[1].violation_mask & Batch3dGlbPreflightViolationMask::TEXTURE_DIM_OVER_BUDGET, 0);
        assert_ne!(res.items[1].violation_mask & Batch3dGlbPreflightViolationMask::TEXTURE_VRAM_OVER_BUDGET, 0);
        assert_ne!(res.items[2].violation_mask & Batch3dGlbPreflightViolationMask::INVALID_GLB_HEADER, 0);

        let resp_bytes = encode_batch3d_glb_preflight_response(&res).expect("GLB 응답 인코딩");
        let decoded_res = decode_batch3d_glb_preflight_response(&resp_bytes).expect("GLB 응답 디코딩");
        assert_eq!(decoded_res, res);
    }

    #[test]
    fn batch3d_payload_decoders_reject_truncated_and_corrupted_inputs_without_panic() {
        assert!(decode_batch3d_lt_bake_request(&[]).is_err());
        assert!(decode_batch3d_lt_bake_request(b"B3LT\x01\x00\x01\x00").is_err());
        assert!(decode_batch3d_lt_bake_response(b"XXXX\x01\x00").is_err());
        assert!(decode_batch3d_glb_preflight_request(b"B3GP\x02\x00\x00\x00").is_err());
        assert!(decode_batch3d_glb_preflight_response(b"R3GP\x01\x00\x01").is_err());
    }
}
