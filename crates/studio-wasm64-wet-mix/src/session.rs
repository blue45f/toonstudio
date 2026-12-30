//! 상주형 `OilWetMixSession` (단일 ROI · 희소 256×256 타일 맵 + 더티 사각형 + 상주 흐림 버퍼).

#![forbid(unsafe_code)]

use alloc::boxed::Box;
use alloc::vec::Vec;
use core::mem;

use crate::dab::{
    apply_wet_mix_dab_cached, blur_wet_mix_footprint, sample_wet_mix_dab_average,
    wet_mix_blur_radius, wet_mix_dab_unit, DabParams, DabTextureParams, PixelBuffer, WeaveTables,
    MAX_RADIUS_PX, MAX_RETAINED_BLUR_FLOATS,
};
use crate::km7::{mix_km7_srgb8, mix_ryb_srgb8, rgb_to_ryb, ryb_to_rgb, Km7Options, MixModel, Srgb8Lut};
use crate::math::{ceil_f32, clamp01, clamp_channel, floor_f32, hypot_f32, pow_f32};
use crate::roi_simd::{
    apply_wet_mix_dab_roi, blur_wet_mix_footprint_roi, sample_wet_mix_dab_average_roi,
    BlurSimdScratch,
};

pub const DEFAULT_TILE_DIM: u32 = 256;
pub const MAX_TILE_AXIS: u32 = 256;
pub const TILE_BITMAP_BYTES: usize = (MAX_TILE_AXIS as usize * MAX_TILE_AXIS as usize) / 8; // 8,192 B
const MAX_ROI_PIXELS: usize = 4_096 * 4_096;

pub const FLAG_RESET_WELL_AND_LOAD: u32 = 1 << 0;
pub const FLAG_USE_SPEED_LOAD: u32 = 1 << 1;
pub const FLAG_FAMILY_OIL: u32 = 1 << 2;
pub const FLAG_HAS_TRAILING_LOOKAHEAD: u32 = 1 << 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WetMixError {
    InvalidDimensions,
    InvalidParameter,
    BufferLengthMismatch,
    OutOfBounds,
    AllocationFailed,
    TileNotLoaded,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum SessionMode {
    SingleRoi = 0,
    SparseTiles = 1,
}

impl SessionMode {
    pub fn from_u32(value: u32) -> Option<Self> {
        match value {
            0 => Some(Self::SingleRoi),
            1 => Some(Self::SparseTiles),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct WetMixDabInput {
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub strength: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct WetMixParams {
    pub radius_px: f32,
    pub hardness: f32,
    pub strength: f32,
    pub wetness: f32,
    pub pickup: f32,
    pub paint_r: f32,
    pub paint_g: f32,
    pub paint_b: f32,
    pub load_depletion: f32,
    pub bristle_streak: f32,
    pub paper_grain_depth: f32,
    pub solvent_dilution: f32,
    pub blur: f32,
    pub blur_jitter: f32,
    pub wetness_jitter: f32,
    pub km7: Km7Options,
    pub initial_load: f32,
    pub mix_model: MixModel,
    pub jitter_seed: u32,
    pub dab_index_base: u32,
    pub flags: u32,
    pub has_trailing_lookahead: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WetMixStateSnapshot {
    pub well_r: f32,
    pub well_g: f32,
    pub well_b: f32,
    pub load: f32,
    pub has_well: bool,
    pub dirty_rect: [u32; 4],
    pub total_dabs_stamped: u32,
}

struct SparseTile {
    key: u16,
    w: u16,
    h: u16,
    rgba: Vec<u8>,
}

struct TileStore {
    width: u32,
    height: u32,
    mode: SessionMode,
    roi_rgba: Vec<u8>,
    roi_initialized: bool,
    tile_loaded_bits: Option<Box<[u8; TILE_BITMAP_BYTES]>>,
    tiles: Vec<SparseTile>,
}

impl TileStore {
    fn try_new_with_spare(
        width: u32,
        height: u32,
        mode: SessionMode,
        spare: &mut Vec<u8>,
    ) -> Result<Self, WetMixError> {
        if width == 0 || height == 0 {
            return Err(WetMixError::InvalidDimensions);
        }
        match mode {
            SessionMode::SingleRoi => {
                let pixels = (width as usize).checked_mul(height as usize).ok_or(WetMixError::InvalidDimensions)?;
                if pixels > MAX_ROI_PIXELS {
                    return Err(WetMixError::InvalidDimensions);
                }
                let bytes = pixels.checked_mul(4).ok_or(WetMixError::InvalidDimensions)?;
                let mut roi_rgba = if spare.capacity() >= bytes {
                    let mut reused = mem::take(spare);
                    reused.truncate(bytes);
                    if reused.len() < bytes {
                        reused.resize(bytes, 0);
                    }
                    reused
                } else {
                    let mut fresh = Vec::new();
                    fresh.try_reserve_exact(bytes).map_err(|_| WetMixError::AllocationFailed)?;
                    fresh.resize(bytes, 0);
                    fresh
                };
                if roi_rgba.len() != bytes {
                    roi_rgba.resize(bytes, 0);
                }
                Ok(Self {
                    width,
                    height,
                    mode,
                    roi_rgba,
                    roi_initialized: false,
                    tile_loaded_bits: None,
                    tiles: Vec::new(),
                })
            }
            SessionMode::SparseTiles => {
                let tx_count = width.div_ceil(DEFAULT_TILE_DIM);
                let ty_count = height.div_ceil(DEFAULT_TILE_DIM);
                if tx_count > MAX_TILE_AXIS || ty_count > MAX_TILE_AXIS {
                    return Err(WetMixError::InvalidDimensions);
                }
                let bits = Box::new([0u8; TILE_BITMAP_BYTES]);
                Ok(Self {
                    width,
                    height,
                    mode,
                    roi_rgba: Vec::new(),
                    roi_initialized: true,
                    tile_loaded_bits: Some(bits),
                    tiles: Vec::new(),
                })
            }
        }
    }

    #[inline(always)]
    fn ensure_roi_initialized(&mut self) {
        if self.mode == SessionMode::SingleRoi && !self.roi_initialized {
            self.roi_rgba.fill(0);
            self.roi_initialized = true;
        }
    }

    fn take_spare_roi(self) -> Vec<u8> {
        self.roi_rgba
    }

    #[inline]
    fn tile_bit_set(&self, key: u16) -> bool {
        match self.tile_loaded_bits.as_ref() {
            Some(bits) => (bits[(key as usize) >> 3] & (1u8 << (key & 7))) != 0,
            None => false,
        }
    }

    #[inline]
    fn mark_tile_loaded(&mut self, key: u16) {
        if let Some(bits) = self.tile_loaded_bits.as_mut() {
            bits[(key as usize) >> 3] |= 1u8 << (key & 7);
        }
    }

    fn upload_tile(&mut self, tx: u32, ty: u32, tw: u32, th: u32, rgba: &[u8]) -> Result<(), WetMixError> {
        let expected = (tw as usize)
            .checked_mul(th as usize)
            .and_then(|p| p.checked_mul(4))
            .ok_or(WetMixError::InvalidDimensions)?;
        if tw == 0 || th == 0 || rgba.len() != expected {
            return Err(WetMixError::BufferLengthMismatch);
        }
        match self.mode {
            SessionMode::SingleRoi => {
                let ox = tx.checked_mul(DEFAULT_TILE_DIM).ok_or(WetMixError::OutOfBounds)?;
                let oy = ty.checked_mul(DEFAULT_TILE_DIM).ok_or(WetMixError::OutOfBounds)?;
                if ox.checked_add(tw).map_or(true, |e| e > self.width)
                    || oy.checked_add(th).map_or(true, |e| e > self.height)
                {
                    return Err(WetMixError::OutOfBounds);
                }
                if ox == 0 && oy == 0 && tw == self.width && th == self.height {
                    self.roi_rgba.copy_from_slice(rgba);
                    self.roi_initialized = true;
                    return Ok(());
                }
                self.ensure_roi_initialized();
                let row_bytes = tw as usize * 4;
                for y in 0..th {
                    let dst_off = (((oy + y) * self.width + ox) as usize) * 4;
                    let src_off = (y as usize) * row_bytes;
                    self.roi_rgba[dst_off..dst_off + row_bytes].copy_from_slice(&rgba[src_off..src_off + row_bytes]);
                }
                Ok(())
            }
            SessionMode::SparseTiles => {
                let max_tx = self.width.div_ceil(DEFAULT_TILE_DIM);
                let max_ty = self.height.div_ceil(DEFAULT_TILE_DIM);
                if tx >= max_tx || ty >= max_ty || tw > DEFAULT_TILE_DIM || th > DEFAULT_TILE_DIM {
                    return Err(WetMixError::OutOfBounds);
                }
                let ox = tx * DEFAULT_TILE_DIM;
                let oy = ty * DEFAULT_TILE_DIM;
                if ox + tw > self.width || oy + th > self.height {
                    return Err(WetMixError::OutOfBounds);
                }
                let key = ((ty << 8) | tx) as u16;
                match self.tiles.binary_search_by_key(&key, |t| t.key) {
                    Ok(idx) => {
                        let entry = &mut self.tiles[idx];
                        if entry.rgba.len() != rgba.len() {
                            entry.rgba.try_reserve_exact(rgba.len().saturating_sub(entry.rgba.len()))
                                .map_err(|_| WetMixError::AllocationFailed)?;
                            entry.rgba.resize(rgba.len(), 0);
                        }
                        entry.w = tw as u16;
                        entry.h = th as u16;
                        entry.rgba.copy_from_slice(rgba);
                    }
                    Err(insert_at) => {
                        let mut buf = Vec::new();
                        buf.try_reserve_exact(rgba.len()).map_err(|_| WetMixError::AllocationFailed)?;
                        buf.extend_from_slice(rgba);
                        self.tiles.try_reserve(1).map_err(|_| WetMixError::AllocationFailed)?;
                        self.tiles.insert(insert_at, SparseTile { key, w: tw as u16, h: th as u16, rgba: buf });
                    }
                }
                self.mark_tile_loaded(key);
                Ok(())
            }
        }
    }

    fn copy_rect_rgba(&self, x0: u32, y0: u32, rw: u32, rh: u32, out: &mut [u8]) {
        let row_bytes = rw as usize * 4;
        if self.mode == SessionMode::SingleRoi {
            for y in 0..rh {
                let src = (((y0 + y) * self.width + x0) as usize) * 4;
                let dst = (y as usize) * row_bytes;
                out[dst..dst + row_bytes].copy_from_slice(&self.roi_rgba[src..src + row_bytes]);
            }
            return;
        }
        out[..rh as usize * row_bytes].fill(0);
        let tx0 = x0 / DEFAULT_TILE_DIM;
        let tx1 = (x0 + rw.saturating_sub(1)) / DEFAULT_TILE_DIM;
        let ty0 = y0 / DEFAULT_TILE_DIM;
        let ty1 = (y0 + rh.saturating_sub(1)) / DEFAULT_TILE_DIM;
        for ty in ty0..=ty1 {
            for tx in tx0..=tx1 {
                let key = ((ty << 8) | tx) as u16;
                if !self.tile_bit_set(key) {
                    continue;
                }
                let Ok(idx) = self.tiles.binary_search_by_key(&key, |t| t.key) else {
                    continue;
                };
                let tile = &self.tiles[idx];
                let tile_ox = tx * DEFAULT_TILE_DIM;
                let tile_oy = ty * DEFAULT_TILE_DIM;
                let cx0 = x0.max(tile_ox);
                let cy0 = y0.max(tile_oy);
                let cx1 = (x0 + rw).min(tile_ox + tile.w as u32);
                let cy1 = (y0 + rh).min(tile_oy + tile.h as u32);
                if cx0 >= cx1 || cy0 >= cy1 {
                    continue;
                }
                let copy_bytes = (cx1 - cx0) as usize * 4;
                for py in cy0..cy1 {
                    let src = (((py - tile_oy) * tile.w as u32 + (cx0 - tile_ox)) as usize) * 4;
                    let dst = (((py - y0) * rw + (cx0 - x0)) as usize) * 4;
                    out[dst..dst + copy_bytes].copy_from_slice(&tile.rgba[src..src + copy_bytes]);
                }
            }
        }
    }

    fn retained_bytes(&self) -> usize {
        let mut total = self.roi_rgba.capacity();
        if self.tile_loaded_bits.is_some() {
            total = total.saturating_add(TILE_BITMAP_BYTES);
        }
        total = total.saturating_add(self.tiles.capacity() * mem::size_of::<SparseTile>());
        for t in &self.tiles {
            total = total.saturating_add(t.rgba.capacity());
        }
        total
    }
}

impl PixelBuffer for TileStore {
    #[inline]
    fn width(&self) -> u32 {
        self.width
    }

    #[inline]
    fn height(&self) -> u32 {
        self.height
    }

    #[inline]
    fn get_px(&self, x: i32, y: i32) -> [u8; 4] {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 {
            return [0; 4];
        }
        let ux = x as u32;
        let uy = y as u32;
        if self.mode == SessionMode::SingleRoi {
            let off = ((uy * self.width + ux) as usize) * 4;
            return [
                self.roi_rgba[off],
                self.roi_rgba[off + 1],
                self.roi_rgba[off + 2],
                self.roi_rgba[off + 3],
            ];
        }
        let key = (((uy / DEFAULT_TILE_DIM) << 8) | (ux / DEFAULT_TILE_DIM)) as u16;
        if !self.tile_bit_set(key) {
            return [0; 4];
        }
        let Ok(idx) = self.tiles.binary_search_by_key(&key, |t| t.key) else {
            return [0; 4];
        };
        let tile = &self.tiles[idx];
        let lx = ux % DEFAULT_TILE_DIM;
        let ly = uy % DEFAULT_TILE_DIM;
        if lx >= tile.w as u32 || ly >= tile.h as u32 {
            return [0; 4];
        }
        let off = ((ly * tile.w as u32 + lx) as usize) * 4;
        [tile.rgba[off], tile.rgba[off + 1], tile.rgba[off + 2], tile.rgba[off + 3]]
    }

    #[inline]
    fn set_px(&mut self, x: i32, y: i32, rgba: [u8; 4]) {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 {
            return;
        }
        let ux = x as u32;
        let uy = y as u32;
        if self.mode == SessionMode::SingleRoi {
            let off = ((uy * self.width + ux) as usize) * 4;
            self.roi_rgba[off..off + 4].copy_from_slice(&rgba);
            return;
        }
        let key = (((uy / DEFAULT_TILE_DIM) << 8) | (ux / DEFAULT_TILE_DIM)) as u16;
        if !self.tile_bit_set(key) {
            return;
        }
        let Ok(idx) = self.tiles.binary_search_by_key(&key, |t| t.key) else {
            return;
        };
        let tile = &mut self.tiles[idx];
        let lx = ux % DEFAULT_TILE_DIM;
        let ly = uy % DEFAULT_TILE_DIM;
        if lx >= tile.w as u32 || ly >= tile.h as u32 {
            return;
        }
        let off = ((ly * tile.w as u32 + lx) as usize) * 4;
        tile.rgba[off..off + 4].copy_from_slice(&rgba);
    }
}

/// 상주형 유화·혼색 세션.
///
/// `SparseTiles` 모드 계약: 호출자는 `stamp_dabs` 전에 도장 반경(흐림 패딩 포함)이 덮는 모든
/// 256×256 타일을 `upload_tile`로 미리 올려야 한다. 미적재 타일 픽셀은 읽기 시 투명 `[0,0,0,0]`으로
/// 취급되고 쓰기는 무시된다.
pub struct OilWetMixSession {
    store: TileStore,
    well: [f32; 3],
    has_well: bool,
    load: f32,
    last_dab: Option<WetMixDabInput>,
    dirty_min_x: u32,
    dirty_min_y: u32,
    dirty_max_x: u32,
    dirty_max_y: u32,
    total_dabs_stamped: u32,
    blur_planes: Vec<f32>,
    blur_line: Vec<f32>,
    blur_simd: BlurSimdScratch,
}

impl OilWetMixSession {
    pub fn try_new(width: u32, height: u32, mode: SessionMode, tile_size: u32) -> Result<Self, WetMixError> {
        let mut none = Vec::new();
        Self::try_new_with_spare(width, height, mode, tile_size, &mut none)
    }

    pub fn try_new_with_spare(
        width: u32,
        height: u32,
        mode: SessionMode,
        tile_size: u32,
        spare_roi: &mut Vec<u8>,
    ) -> Result<Self, WetMixError> {
        if mode == SessionMode::SparseTiles && tile_size != 0 && tile_size != DEFAULT_TILE_DIM {
            return Err(WetMixError::InvalidParameter);
        }
        let store = TileStore::try_new_with_spare(width, height, mode, spare_roi)?;
        Ok(Self {
            store,
            well: [0.0; 3],
            has_well: false,
            load: 1.0,
            last_dab: None,
            dirty_min_x: 0,
            dirty_min_y: 0,
            dirty_max_x: 0,
            dirty_max_y: 0,
            total_dabs_stamped: 0,
            blur_planes: Vec::new(),
            blur_line: Vec::new(),
            blur_simd: BlurSimdScratch::new(),
        })
    }

    pub fn into_spare_roi(self) -> Vec<u8> {
        self.store.take_spare_roi()
    }

    pub fn upload_tile(&mut self, tx: u32, ty: u32, tw: u32, th: u32, rgba: &[u8]) -> Result<(), WetMixError> {
        self.store.upload_tile(tx, ty, tw, th, rgba)
    }

    fn expand_dirty(&mut self, cx: f32, cy: f32, r: f32) {
        if !cx.is_finite() || !cy.is_finite() || !r.is_finite() || r <= 0.0 {
            return;
        }
        let w = self.store.width;
        let h = self.store.height;
        let x0 = (floor_f32(cx - r).max(0.0) as u32).min(w);
        let y0 = (floor_f32(cy - r).max(0.0) as u32).min(h);
        let x1 = ((ceil_f32(cx + r).max(0.0) as u32).saturating_add(1)).min(w);
        let y1 = ((ceil_f32(cy + r).max(0.0) as u32).saturating_add(1)).min(h);
        if x0 >= x1 || y0 >= y1 {
            return;
        }
        if self.dirty_max_x == 0 || self.dirty_max_y == 0 {
            self.dirty_min_x = x0;
            self.dirty_min_y = y0;
            self.dirty_max_x = x1;
            self.dirty_max_y = y1;
        } else {
            self.dirty_min_x = self.dirty_min_x.min(x0);
            self.dirty_min_y = self.dirty_min_y.min(y0);
            self.dirty_max_x = self.dirty_max_x.max(x1);
            self.dirty_max_y = self.dirty_max_y.max(y1);
        }
    }

    pub fn dirty_rect(&self) -> [u32; 4] {
        if self.dirty_max_x <= self.dirty_min_x || self.dirty_max_y <= self.dirty_min_y {
            [0, 0, 0, 0]
        } else {
            [
                self.dirty_min_x,
                self.dirty_min_y,
                self.dirty_max_x - self.dirty_min_x,
                self.dirty_max_y - self.dirty_min_y,
            ]
        }
    }

    pub fn stamp_dabs_packed(&mut self, dabs_f32: &[f32], params: &WetMixParams) -> Result<usize, WetMixError> {
        let local_lut = if params.mix_model == MixModel::Km7 { Some(Srgb8Lut::new()) } else { None };
        let local_weave = if params.paper_grain_depth > 0.0 { WeaveTables::try_new() } else { None };
        self.stamp_dabs_packed_cached(dabs_f32, params, local_lut.as_ref(), local_weave.as_ref())
    }

    pub fn stamp_dabs_packed_cached(
        &mut self,
        dabs_f32: &[f32],
        params: &WetMixParams,
        km7_lut: Option<&Srgb8Lut>,
        weave: Option<&WeaveTables>,
    ) -> Result<usize, WetMixError> {
        let dab_count = dabs_f32.len() / 4;
        let strength = clamp01(params.strength);
        let safe_radius = if params.radius_px.is_finite() { params.radius_px.clamp(1.0, MAX_RADIUS_PX) } else { 1.0 };
        let hardness = clamp01(params.hardness);
        let wetness = clamp01(params.wetness);
        let pickup = clamp01(params.pickup);
        let paint_r = clamp_channel(params.paint_r);
        let paint_g = clamp_channel(params.paint_g);
        let paint_b = clamp_channel(params.paint_b);
        let depletion = clamp01(params.load_depletion);
        let bristle_streak = clamp01(params.bristle_streak);
        let paper_grain_depth = clamp01(params.paper_grain_depth);
        let dilution_scale = 1.0 - clamp01(params.solvent_dilution) * 0.65;
        let blur = clamp01(params.blur);
        let blur_jitter = clamp01(params.blur_jitter);
        let wetness_jitter = clamp01(params.wetness_jitter);

        if (params.flags & FLAG_RESET_WELL_AND_LOAD) != 0 {
            self.has_well = false;
            self.well = [0.0; 3];
            self.load = clamp01(params.initial_load);
            self.last_dab = None;
        }
        if strength <= 0.0 || dab_count == 0 {
            return Ok(0);
        }
        if params.has_trailing_lookahead && dab_count < 2 {
            return Ok(0);
        }
        self.store.ensure_roi_initialized();

        let use_speed_load = (params.flags & FLAG_USE_SPEED_LOAD) != 0;
        let pigment_skip = if (params.flags & FLAG_FAMILY_OIL) != 0 { 0.38f32 } else { 0.48f32 };
        let paint_ryb = if params.mix_model == MixModel::Ryb {
            rgb_to_ryb(paint_r / 255.0, paint_g / 255.0, paint_b / 255.0)
        } else {
            [0.0; 3]
        };
        let paint_back = if params.mix_model == MixModel::Ryb {
            ryb_to_rgb(paint_ryb[0], paint_ryb[1], paint_ryb[2])
        } else {
            [0.0; 3]
        };

        let dab_at = |idx: usize| -> WetMixDabInput {
            let base = idx * 4;
            WetMixDabInput {
                x: dabs_f32[base],
                y: dabs_f32[base + 1],
                size: dabs_f32[base + 2],
                strength: dabs_f32[base + 3],
            }
        };

        let stamp_limit = if params.has_trailing_lookahead { dab_count - 1 } else { dab_count };
        let mut stamped = 0usize;
        for i in 0..stamp_limit {
            let d = dab_at(i);
            let dab_idx = params.dab_index_base.wrapping_add(i as u32);
            let raw_scaled = safe_radius * (if d.size.is_finite() { d.size } else { 0.0 });
            let dab_radius = raw_scaled.clamp(1.0, MAX_RADIUS_PX);
            let has_prev = i > 0 || self.last_dab.is_some();
            let prev = if i > 0 { dab_at(i - 1) } else { self.last_dab.unwrap_or(d) };
            let next = if i + 1 < dab_count { dab_at(i + 1) } else { d };
            let tx_raw = next.x - prev.x;
            let tx = if tx_raw == 0.0 { 1.0 } else { tx_raw };
            let ty = next.y - prev.y;

            let coverage_scale = if use_speed_load && has_prev {
                let travel = hypot_f32(d.x - prev.x, d.y - prev.y);
                let speed = clamp01((travel / safe_radius - 0.25) / 1.5);
                clamp01(1.0 - pigment_skip * 0.85 * pow_f32(speed, 1.15))
            } else {
                1.0
            };

            let sample_dab = DabParams { cx: d.x, cy: d.y, radius: dab_radius, hardness, strength: 1.0 };
            let sampled = if self.store.mode == SessionMode::SingleRoi {
                sample_wet_mix_dab_average_roi(&self.store.roi_rgba, self.store.width as usize, self.store.height as usize, sample_dab)
            } else {
                sample_wet_mix_dab_average(&self.store, sample_dab)
            };
            if let Some(sampled) = sampled {
                if !self.has_well {
                    self.well = sampled;
                    self.has_well = true;
                } else {
                    self.well[0] += (sampled[0] - self.well[0]) * pickup;
                    self.well[1] += (sampled[1] - self.well[1]) * pickup;
                    self.well[2] += (sampled[2] - self.well[2]) * pickup;
                }
            }

            let dab_wetness = if wetness_jitter > 0.0 {
                let u = wet_mix_dab_unit(params.jitter_seed, dab_idx, 0x5bd1_e995);
                clamp01(wetness + (u * 2.0 - 1.0) * wetness_jitter)
            } else {
                wetness
            };

            let deposit = if self.has_well {
                match params.mix_model {
                    MixModel::Km7 => {
                        let Some(lut) = km7_lut else { return Err(WetMixError::InvalidParameter); };
                        mix_km7_srgb8(
                            lut,
                            paint_r, paint_g, paint_b,
                            self.well[0], self.well[1], self.well[2],
                            dab_wetness,
                            params.km7,
                        )
                    }
                    MixModel::Ryb => mix_ryb_srgb8(
                        paint_r, paint_g, paint_b,
                        self.well[0], self.well[1], self.well[2],
                        dab_wetness,
                        paint_ryb, paint_back,
                    ),
                    MixModel::Lerp => [
                        paint_r + (self.well[0] - paint_r) * dab_wetness,
                        paint_g + (self.well[1] - paint_g) * dab_wetness,
                        paint_b + (self.well[2] - paint_b) * dab_wetness,
                    ],
                }
            } else {
                [paint_r, paint_g, paint_b]
            };

            let dab_strength = strength * self.load * coverage_scale * dilution_scale * d.strength;
            let tex = DabTextureParams::build(d.x, d.y, dab_radius, tx, ty, bristle_streak, paper_grain_depth);
            let apply_dab = DabParams { cx: d.x, cy: d.y, radius: dab_radius, hardness, strength: dab_strength };
            if self.store.mode == SessionMode::SingleRoi {
                let w = self.store.width as usize;
                let h = self.store.height as usize;
                apply_wet_mix_dab_roi(&mut self.store.roi_rgba, w, h, apply_dab, deposit, tex.as_ref(), weave);
            } else {
                apply_wet_mix_dab_cached(&mut self.store, apply_dab, deposit, tex.as_ref(), weave);
            }

            if blur > 0.0 {
                let dab_blur = blur * (1.0 - blur_jitter * wet_mix_dab_unit(params.jitter_seed, dab_idx, 0x68e3_1da4));
                if dab_blur > 0.0 {
                    let blur_r_pad = wet_mix_blur_radius(dab_radius) as f32;
                    let ok = if self.store.mode == SessionMode::SingleRoi {
                        let w = self.store.width as usize;
                        let h = self.store.height as usize;
                        blur_wet_mix_footprint_roi(&mut self.store.roi_rgba, w, h, apply_dab, dab_blur * d.strength, &mut self.blur_simd)
                    } else {
                        blur_wet_mix_footprint(&mut self.store, apply_dab, dab_blur * d.strength, &mut self.blur_planes, &mut self.blur_line)
                    };
                    if !ok {
                        return Err(WetMixError::AllocationFailed);
                    }
                    self.expand_dirty(d.x, d.y, dab_radius + blur_r_pad);
                } else {
                    self.expand_dirty(d.x, d.y, dab_radius);
                }
            } else {
                self.expand_dirty(d.x, d.y, dab_radius);
            }

            if depletion > 0.0 && self.load > 0.0 {
                self.load = (self.load * (1.0 - depletion)).max(0.0);
            }
            self.last_dab = Some(d);
            self.total_dabs_stamped = self.total_dabs_stamped.wrapping_add(1);
            stamped += 1;
        }
        if self.blur_planes.capacity() > MAX_RETAINED_BLUR_FLOATS {
            self.blur_planes.clear();
            self.blur_planes.shrink_to_fit();
        }
        if self.blur_line.capacity() > 4096 * 4 {
            self.blur_line.clear();
            self.blur_line.shrink_to_fit();
        }
        self.blur_simd.shrink_if_oversized(MAX_RETAINED_BLUR_FLOATS / 4, 4096);
        Ok(stamped)
    }

    pub fn read_dirty_rgba(&mut self, out_rgba: &mut [u8]) -> Result<[u32; 4], WetMixError> {
        let rect = self.dirty_rect();
        if rect[2] == 0 || rect[3] == 0 {
            return Ok([0, 0, 0, 0]);
        }
        self.store.ensure_roi_initialized();
        let needed = (rect[2] as usize)
            .checked_mul(rect[3] as usize)
            .and_then(|p| p.checked_mul(4))
            .ok_or(WetMixError::InvalidDimensions)?;
        if out_rgba.len() < needed {
            return Err(WetMixError::BufferLengthMismatch);
        }
        self.store.copy_rect_rgba(rect[0], rect[1], rect[2], rect[3], &mut out_rgba[..needed]);
        self.dirty_min_x = 0;
        self.dirty_min_y = 0;
        self.dirty_max_x = 0;
        self.dirty_max_y = 0;
        Ok(rect)
    }

    pub fn state_snapshot(&self) -> WetMixStateSnapshot {
        WetMixStateSnapshot {
            well_r: self.well[0],
            well_g: self.well[1],
            well_b: self.well[2],
            load: self.load,
            has_well: self.has_well,
            dirty_rect: self.dirty_rect(),
            total_dabs_stamped: self.total_dabs_stamped,
        }
    }

    pub fn loaded_tile_count(&self) -> u32 {
        match self.store.mode {
            SessionMode::SingleRoi => 1,
            SessionMode::SparseTiles => self.store.tiles.len() as u32,
        }
    }

    pub fn retained_bytes(&self) -> usize {
        self.store
            .retained_bytes()
            .saturating_add(self.blur_planes.capacity() * mem::size_of::<f32>())
            .saturating_add(self.blur_line.capacity() * mem::size_of::<f32>())
            .saturating_add(self.blur_simd.retained_bytes())
            .saturating_add(mem::size_of::<Self>())
    }
}
