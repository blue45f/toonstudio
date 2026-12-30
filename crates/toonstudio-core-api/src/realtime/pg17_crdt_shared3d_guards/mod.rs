#![forbid(unsafe_code)]
//! `StudioCrdtService` 순수 Rust 공유 3D 스테이지·BG3D 6패스 번들·R8 그레인 참조 가드.
//!
//! ## 구현 범위 (`current`)
//! - **공유 3D 스테이지 루트([`shared3d_roots`], [`shared3d_entry`]):**
//!   `studio-shared-3d-stage-records-v1`, `studio-shared-3d-stage-visibility-receipts-v1`,
//!   `studio-shared-3d-stage-record:*`, `studio-shared-3d-stage-visibility-receipt:*`의
//!   UTF-16 길이 접두사 복합 키, 미지원 `studio-shared-3d-*`/`shared-3d-*` 루트 차단,
//!   정규 JSON 페이로드(8 KiB 참조 전용 + 12 KiB 전체 엔트리), 이벤트 생성 상한(256건·
//!   마지막 슬롯 remove-wins 예약) 및 인과 선행 이벤트 검증, 페이지 실존 및 1 MiB 컬렉션 예산,
//!   불변 식별자 보존(`preserves`)과 수렴 승인(`admits`).
//! - **BG3D 6패스 번들 형상([`bg3d_shape`], [`bg3d_image_edits`]):**
//!   `studio-bg3d-bundle-revisions-v1`, `studio-bg3d-bundle-active-v1`, 미지원 `studio-bg3d-bundle-*`
//!   루트 차단, revision 정규 키·비순환 부모 체인·불변성, 활성 head 정합,
//!   `scene-element:*`(`type == "reference"`)의 6패스 속성·필터 마스크·소재 편집 계약·`base:`/`prop:`
//!   후보 참조 검증, 삭제 대상(`deleted == true` 및 미확인 `studio-deletion-ops`) 반영.
//! - **R8 텍스처 그레인 참조([`r8_grain`]):**
//!   `strokes` 내 중첩 `Y.Map`의 `brushDynamics.grain.source`(`r8-texture-v1`) 정규 계약 검증,
//!   `payloadVersion` 연속성(`4 | 5 | 6 | 7`), 동일 `assetId` 내 해시/메타데이터 충돌 차단,
//!   250개 자산 한도 및 `before -> merged` 불변성 검증.

mod bg3d_image_edits;
pub(crate) mod bg3d_shape;
pub(crate) mod r8_grain;
mod shared3d_entry;
pub(crate) mod shared3d_roots;
mod ymap_view;

#[cfg(test)]
mod bg3d_r8_tests;
#[cfg(test)]
mod tests;

use super::pg17_crdt_guards::DocIndex;
use super::room_types::{has_control_char, utf16_len};
use crate::realtime::yjs_protocol_v1::{ItemContent, ItemParent, Lib0Any, YjsItem, YjsStruct, YjsUpdate};
use ymap_view::YDocMaps;

pub(super) const MAX_SAFE_INT_U64: u64 = 9_007_199_254_740_991;
pub(super) const MAX_SAFE_INT_F64: f64 = 9_007_199_254_740_991.0;
const STUDIO_CRDT_ID_MAX_UTF16: usize = 160;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shared3dGuardError {
    UnknownShared3dRoot,
    InvalidShared3dStageRoot,
    Shared3dHistoryMutation,
    Shared3dEventGap,
    UnknownBg3dRoot,
    InvalidBg3dBundleShape,
    Bg3dHistoryMutation,
    InvalidR8GrainReference,
    R8GrainAssetConflict,
    R8GrainMutation,
}

/// 대상 업데이트가 공유 3D, BG3D 6패스, 또는 R8 그레인 관련 루트·필드를 언급하는지 O(n) 무할당으로 판별한다.
/// 해당하지 않는 일반 문서는 `DocIndex` 구축 없이 0 오버헤드로 통과한다.
pub(crate) fn update_mentions_shared3d_bg3d_r8(update: &YjsUpdate) -> bool {
    update.clients.iter().any(|block| {
        block.structs.iter().any(|st| match st {
            YjsStruct::Item(item) => item_mentions_shared3d_bg3d_r8(item),
            YjsStruct::Gc { .. } | YjsStruct::Skip { .. } => false,
        })
    })
}

fn item_mentions_shared3d_bg3d_r8(item: &YjsItem) -> bool {
    if let Some(ItemParent::YKey(root)) = item.parent.as_ref() {
        if shared3d_roots::is_any_shared3d_root_prefix(root)
            || bg3d_shape::is_any_bg3d_root_prefix(root)
        {
            return true;
        }
        if root == "strokes" && item.parent_sub.is_none() {
            return true;
        }
        if root.starts_with("scene-element:") {
            let Some(sub) = item.parent_sub.as_deref() else {
                return true;
            };
            if bg3d_shape::is_bg3d_marker_sub_key(sub) {
                return true;
            }
        }
    }
    if item.parent_sub.as_deref() == Some("brushDynamics") {
        return true;
    }
    if item
        .parent_sub
        .as_deref()
        .is_some_and(bg3d_shape::is_bg3d_marker_sub_key)
    {
        return true;
    }
    content_mentions_bg3d_or_r8_marker(&item.content)
}

fn content_mentions_bg3d_or_r8_marker(content: &ItemContent) -> bool {
    match content {
        ItemContent::Any(items) => items.iter().any(lib0_any_mentions_marker),
        ItemContent::Json(items) => items.iter().any(|raw| {
            raw.contains("bg3d-lt-artifact:")
                || raw.contains("bg3d-sixpass-bundle")
                || raw.contains("r8-texture-v1")
        }),
        _ => false,
    }
}

fn lib0_any_mentions_marker(val: &Lib0Any) -> bool {
    match val {
        Lib0Any::String(s) => s.starts_with("bg3d-lt-artifact:"),
        Lib0Any::Object(entries) => entries.iter().any(|(k, v)| {
            (k == "kind"
                && matches!(
                    v,
                    Lib0Any::String(s) if s == "bg3d-sixpass-bundle" || s == "r8-texture-v1"
                ))
                || (k == "grain" && matches!(v, Lib0Any::Object(_)))
        }),
        _ => false,
    }
}

/// 단독 문서 또는 스냅샷 상태에서 공유 3D·BG3D 6패스·R8 그레인 스키마와 불변식을 검증한다.
pub(crate) fn validate_shared3d_bg3d_r8_state(
    doc: &YjsUpdate,
) -> Result<(), Shared3dGuardError> {
    if !update_mentions_shared3d_bg3d_r8(doc) {
        return Ok(());
    }
    let index = DocIndex::build(doc);
    let maps = YDocMaps::build(&index);
    shared3d_roots::validate_shared3d_stage_roots(&maps)?;
    bg3d_shape::validate_bg3d_bundle_roots(&maps)?;
    r8_grain::validate_r8_grain_state(&maps)?;
    Ok(())
}

/// `before` → `merged` 전이에서 공유 3D·BG3D 6패스·R8 그레인의 스키마·단조성·승인 조건을 검증한다.
pub(crate) fn check_shared3d_bg3d_r8_transition(
    before: &YjsUpdate,
    merged: &YjsUpdate,
) -> Result<(), Shared3dGuardError> {
    if !update_mentions_shared3d_bg3d_r8(before) && !update_mentions_shared3d_bg3d_r8(merged) {
        return Ok(());
    }
    let before_idx = DocIndex::build(before);
    let merged_idx = DocIndex::build(merged);
    let before_maps = YDocMaps::build(&before_idx);
    let merged_maps = YDocMaps::build(&merged_idx);
    shared3d_roots::check_shared3d_transition(&before_maps, &merged_maps)?;
    bg3d_shape::check_bg3d_transition(&before_maps, &merged_maps)?;
    r8_grain::check_r8_grain_transition(&before_maps, &merged_maps)?;
    Ok(())
}

pub(super) fn is_bounded_studio_crdt_id(value: &str) -> bool {
    let len = utf16_len(value);
    len > 0 && len <= STUDIO_CRDT_ID_MAX_UTF16 && !has_control_char(value)
}

/// JS `encodeURIComponent`와 바이트 단위로 동일한 인코더.
pub(super) fn encode_uri_component(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        let unreserved = b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')');
        if unreserved {
            out.push(char::from(b));
        } else {
            out.push('%');
            out.push(char::from(HEX[(b >> 4) as usize]));
            out.push(char::from(HEX[(b & 0x0f) as usize]));
        }
    }
    out
}

/// JS `decodeURIComponent`와 동일한 UTF-8 디코더.
pub(super) fn decode_uri_component(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_nibble(bytes[i + 1])?;
            let lo = hex_nibble(bytes[i + 2])?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// ECMAScript `Number::toString(10)`과 동일한 유한 부동소수 직렬화.
pub(super) fn format_js_number(f: f64) -> String {
    if !f.is_finite() || f == 0.0 {
        return "0".to_owned();
    }
    if f.fract() == 0.0 && f.abs() <= MAX_SAFE_INT_F64 {
        return (f as i64).to_string();
    }
    let abs = f.abs();
    let raw = format!("{f}");
    if (1e-6..1e21).contains(&abs) {
        return raw;
    }
    if abs < 1e-6 {
        let (sign, unsigned) = match raw.strip_prefix('-') {
            Some(rest) => ("-", rest),
            None => ("", raw.as_str()),
        };
        if let Some(frac) = unsigned.strip_prefix("0.") {
            let zeros = frac.bytes().take_while(|&b| b == b'0').count();
            let sig = &frac[zeros..];
            let exp = -(zeros as i32 + 1);
            if sig.len() == 1 {
                return format!("{sign}{sig}e{exp}");
            }
            return format!("{sign}{}.{}e{exp}", &sig[..1], &sig[1..]);
        }
    }
    raw
}
