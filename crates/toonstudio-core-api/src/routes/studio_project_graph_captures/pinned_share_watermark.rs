#![forbid(unsafe_code)]
//! 고정 검수 공유(Pinned Share) 브라우저 출처·속도 제한 가드 및 순수 Rust PNG/JPEG 워터마크 합성기.

use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, OnceLock};

use crate::config::ServerConfig;
use crate::crypto::{sha256, sha256_hex, unix_timestamp_ms};
use crate::http_types::HttpRequest;
use crate::routes::production_collaboration::cover_jpeg_decoder::decode_jpeg_oriented;
use crate::routes::production_collaboration::cover_png_codec::{
    decode_png, encode_png_rgba, RgbaImage,
};
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::security_middleware::{
    is_allowed_csrf_origin, is_same_request_origin, ApiError, CSRF_HEADER, CSRF_HEADER_VALUE,
};

use super::err_code;

pub(super) const MAX_WATERMARK_BYTES: usize = 25 * 1024 * 1024;
pub(super) const MAX_WATERMARK_PIXELS: u64 = 40_000_000;
const MAX_WATERMARK_CACHE_ENTRIES: usize = 16;
const MAX_WATERMARK_CACHE_BYTES: usize = 16 * 1024 * 1024;
const RATE_WINDOW_MS: u64 = 60_000;
const MAX_RATE_IDENTITIES: usize = 10_000;

#[derive(Clone, Copy)]
pub(super) enum PinnedShareRateKind {
    Read,
    Image,
    Comment,
}

impl PinnedShareRateKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Image => "image",
            Self::Comment => "comment",
        }
    }

    fn limit(self) -> u32 {
        match self {
            Self::Read => 120,
            Self::Image => 40,
            Self::Comment => 20,
        }
    }
}

struct RateBucket {
    count: u32,
    expires_at_ms: u64,
}

#[derive(Default)]
struct RateLimiterState {
    buckets: HashMap<[u8; 32], RateBucket>,
    next_sweep_at_ms: u64,
}

fn rate_limiter() -> &'static Mutex<RateLimiterState> {
    static STATE: OnceLock<Mutex<RateLimiterState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(RateLimiterState::default()))
}

/// 게스트 POST 요청(`view|page|feedback|decision`)에 대한 명시적 CSRF 헤더 및 브라우저 출처 검증.
pub(super) fn require_pinned_share_browser_origin(
    req: &HttpRequest,
    config: &ServerConfig,
) -> Result<(), ApiError> {
    let proof = req.single_header(CSRF_HEADER);
    let has_any_origin = req
        .headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("origin"));
    let origin = req.single_header("origin");
    let metadata_ok = !has_any_origin
        && req.single_header("sec-fetch-site") == Some("same-origin")
        && matches!(
            req.single_header("sec-fetch-mode"),
            Some("cors" | "same-origin")
        );
    let origin_ok = origin
        .is_some_and(|o| is_same_request_origin(o, req, config) || is_allowed_csrf_origin(o, config));
    if proof != Some(CSRF_HEADER_VALUE) || !(metadata_ok || origin_ok) {
        return Err(ApiError::forbidden("공유 요청의 출처를 확인할 수 없어요."));
    }
    Ok(())
}

/// IP별 + 접근 토큰별 분당 속도 제한(`read 120/m`, `image 40/m`, `comment 20/m`).
pub(super) fn limit_pinned_share_request(
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
    config: &ServerConfig,
    kind: PinnedShareRateKind,
    access_key: Option<&str>,
) -> Result<(), ApiError> {
    let ip = resolve_rate_limit_client_ip(req, peer, config)
        .unwrap_or_else(|| "unknown".to_string());
    let now_ms = unix_timestamp_ms();
    let limit = kind.limit();
    let kind_s = kind.as_str();
    let mut keys = Vec::with_capacity(2);
    keys.push(sha256(format!("pinned-share:{kind_s}:address:{ip}").as_bytes()));
    if let Some(ak) = access_key.filter(|s| !s.is_empty()) {
        keys.push(sha256(format!("pinned-share:{kind_s}:access:{ak}").as_bytes()));
    }
    let Ok(mut state) = rate_limiter().lock() else {
        return Err(err_code(
            429,
            "studio_pinned_share_rate_limited",
            "잠시 후 다시 시도해 주세요.",
        ));
    };
    if now_ms >= state.next_sweep_at_ms {
        state.buckets.retain(|_, b| b.expires_at_ms > now_ms);
        state.next_sweep_at_ms = now_ms.saturating_add(RATE_WINDOW_MS);
    }
    for key in keys {
        match state.buckets.get_mut(&key) {
            Some(bucket) if bucket.expires_at_ms > now_ms => {
                if bucket.count >= limit {
                    return Err(err_code(
                        429,
                        "studio_pinned_share_rate_limited",
                        "잠시 후 다시 시도해 주세요.",
                    ));
                }
                bucket.count = bucket.count.saturating_add(1);
            }
            Some(bucket) => {
                bucket.count = 1;
                bucket.expires_at_ms = now_ms.saturating_add(RATE_WINDOW_MS);
            }
            None => {
                if state.buckets.len() >= MAX_RATE_IDENTITIES {
                    state.buckets.retain(|_, b| b.expires_at_ms > now_ms);
                    state.next_sweep_at_ms = now_ms.saturating_add(RATE_WINDOW_MS);
                    if state.buckets.len() >= MAX_RATE_IDENTITIES {
                        return Err(err_code(
                            429,
                            "studio_pinned_share_rate_limited",
                            "잠시 후 다시 시도해 주세요.",
                        ));
                    }
                }
                state.buckets.insert(
                    key,
                    RateBucket {
                        count: 1,
                        expires_at_ms: now_ms.saturating_add(RATE_WINDOW_MS),
                    },
                );
            }
        }
    }
    Ok(())
}

/// 순수 Rust 워터마크 지원 여부(PNG/Baseline JPEG만 허용, 정적 WebP는 fail-closed 차단).
pub(super) fn supports_pinned_share_watermark(
    media_type: &str,
    byte_length: usize,
    width: u32,
    height: u32,
) -> bool {
    if !matches!(media_type, "image/png" | "image/jpeg") {
        return false;
    }
    byte_length > 0
        && byte_length <= MAX_WATERMARK_BYTES
        && width > 0
        && height > 0
        && u64::from(width) * u64::from(height) <= MAX_WATERMARK_PIXELS
}

#[derive(Default)]
struct WatermarkCache {
    order: VecDeque<String>,
    entries: HashMap<String, Vec<u8>>,
    total_bytes: usize,
}

fn watermark_cache() -> &'static Mutex<WatermarkCache> {
    static CACHE: OnceLock<Mutex<WatermarkCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(WatermarkCache::default()))
}

fn burn_pixels(img: &mut RgbaImage) {
    let w = img.width as usize;
    let h = img.height as usize;
    let band_height = ((h as f64) * 0.045).round().max(12.0) as usize;
    let band_start = h.saturating_sub(band_height);
    for y in 0..h {
        let bottom_band = y >= band_start;
        for x in 0..w {
            let diagonal = (x + y) % 180 < 26;
            if !diagonal && !bottom_band {
                continue;
            }
            let strength = if bottom_band { 0.42_f64 } else { 0.20_f64 };
            let idx = (y * w + x) * 4;
            for c in 0..3 {
                let v = f64::from(img.data[idx + c]);
                let blended = (v * (1.0 - strength) + 96.0 * strength).round().clamp(0.0, 255.0);
                img.data[idx + c] = blended as u8;
            }
            img.data[idx + 3] = 255;
        }
    }
}

/// PNG·Baseline JPEG에 대각선 띠(0.20)·하단 띠(0.42) 워터마크를 직접 합성한 PNG를 반환한다.
/// 정적 WebP나 디코딩 실패 시 원본 폴백 없이 fail-closed 오류를 반환한다.
pub(super) fn render_pinned_share_watermark(
    bytes: &[u8],
    media_type: &str,
    expected_width: u32,
    expected_height: u32,
) -> Result<Vec<u8>, ApiError> {
    if !supports_pinned_share_watermark(media_type, bytes.len(), expected_width, expected_height) {
        return Err(err_code(
            503,
            "studio_pinned_share_unavailable",
            "보호 검수 워터마크 이미지를 생성할 수 없어요.",
        ));
    }
    let cache_key = sha256_hex(
        &[
            bytes,
            format!("{media_type}:{expected_width}x{expected_height}").as_bytes(),
        ]
        .concat(),
    );
    if let Ok(cache) = watermark_cache().lock() {
        if let Some(hit) = cache.entries.get(&cache_key) {
            return Ok(hit.clone());
        }
    }

    let mut decoded = match media_type {
        "image/png" => decode_png(bytes).or_else(|_| super::capture_png::decode_wide_rgb_rgba_png(bytes)),
        "image/jpeg" => decode_jpeg_oriented(bytes),
        _ => Err("unsupported watermark format"),
    }
    .map_err(|_| {
        err_code(
            503,
            "studio_pinned_share_unavailable",
            "보호 검수 이미지 디코딩에 실패했어요.",
        )
    })?;
    if decoded.width != expected_width || decoded.height != expected_height {
        return Err(err_code(
            503,
            "studio_pinned_share_unavailable",
            "디코딩된 이미지 크기가 고정 페이지와 일치하지 않아요.",
        ));
    }

    burn_pixels(&mut decoded);
    let encoded = encode_png_rgba(&decoded);

    if encoded.len() <= MAX_WATERMARK_CACHE_BYTES {
        if let Ok(mut cache) = watermark_cache().lock() {
            while cache.entries.len() >= MAX_WATERMARK_CACHE_ENTRIES
                || cache.total_bytes + encoded.len() > MAX_WATERMARK_CACHE_BYTES
            {
                let Some(oldest) = cache.order.pop_front() else {
                    break;
                };
                if let Some(removed) = cache.entries.remove(&oldest) {
                    cache.total_bytes = cache.total_bytes.saturating_sub(removed.len());
                }
            }
            if !cache.entries.contains_key(&cache_key) {
                cache.total_bytes += encoded.len();
                cache.order.push_back(cache_key.clone());
                cache.entries.insert(cache_key, encoded.clone());
            }
        }
    }

    Ok(encoded)
}
