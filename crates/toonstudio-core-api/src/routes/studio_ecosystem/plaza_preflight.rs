#![forbid(unsafe_code)]
//! 파티 스타일시트 인계 팩 및 PSD(`8BPS`) 26바이트 바이너리 헤더 프리플라이트 점검 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::sse_runtime::StudioEcosystemRuntime;
use super::types::{
    PartyStarterKitPack, StarterKitColorChip, StudioEcosystemLedger, COLOR_PROFILES,
    HANDOFF_PROOF_STORE_MAX_ENTRIES,
};
use super::{
    bounded_integer, bounded_text, no_store_json, now_iso, parse_json_object, require_actor,
    service_unavailable, with_ledger,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn default_starter_kit(party_id: &str) -> PartyStarterKitPack {
    PartyStarterKitPack {
        party_id: party_id.to_string(),
        work_title: "공유 검수 파티 기본 인계 팩".to_string(),
        canvas_width_px: 1440,
        dpi: 300,
        color_profile: "sRGB".to_string(),
        brush_spec_ko: "주선 G펜 6~8px · 안티에일리어싱 중간 고정".to_string(),
        perspective_guide_ko: "콘티 가이드 레이어 소실점 기준 유지".to_string(),
        color_chips: vec![
            StarterKitColorChip {
                role_ko: "주선 잉크".to_string(),
                hex: "#1C1917".to_string(),
            },
            StarterKitColorChip {
                role_ko: "기본 피부톤".to_string(),
                hex: "#F5DFD2".to_string(),
            },
        ],
        updated_at: now_iso(),
    }
}

pub(super) fn handle_get_starter_kit(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    ctx: &RequestContext,
    party_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let clean_id = bounded_text(
        Some(&Value::String(party_id_param.to_string())),
        "파티 식별자",
        128,
        true,
    )?;
    let val = with_ledger(state, ledger, true, |data| {
        let pack = data
            .starter_kits
            .get(&clean_id)
            .cloned()
            .unwrap_or_else(|| default_starter_kit(&clean_id));
        Ok(json!(pack))
    })?;
    Ok(no_store_json(200, &val))
}

fn is_hex_color(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn handle_save_starter_kit(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    party_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let clean_id = bounded_text(
        Some(&Value::String(party_id_param.to_string())),
        "파티 식별자",
        128,
        true,
    )?;
    let body = parse_json_object(req)?;

    let (pack_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        let party_creator = data.plaza_party_creator_user_id(&clean_id).map(str::to_string);
        if party_creator.as_deref().is_some_and(|c| c != actor) {
            return Err(ApiError::forbidden("이 인계 팩을 바꿀 권한이 없어요."));
        }
        let owner = data.starter_kit_owners.get(&clean_id).cloned();
        if owner
            .as_deref()
            .is_some_and(|o| o != actor && party_creator.as_deref() != Some(actor.as_str()))
        {
            return Err(ApiError::forbidden("이 인계 팩을 바꿀 권한이 없어요."));
        }
        if owner.is_none() && data.starter_kits.len() >= HANDOFF_PROOF_STORE_MAX_ENTRIES {
            return Err(service_unavailable("인계 팩 저장 공간이 가득 찼어요."));
        }
        let width = bounded_integer(body.get("canvasWidthPx"), "원고 가로 폭", 400, 10_000)? as u32;
        let dpi = bounded_integer(body.get("dpi"), "원고 해상도", 72, 1200)? as u32;
        let Some(raw_chips) = body.get("colorChips").and_then(Value::as_array) else {
            return Err(ApiError::bad_request("컬러칩은 12개 이내로 입력해 주세요."));
        };
        if raw_chips.len() > 12 {
            return Err(ApiError::bad_request("컬러칩은 12개 이내로 입력해 주세요."));
        }
        let mut chips = Vec::new();
        for c in raw_chips {
            if let Some(obj) = c.as_object() {
                let role_raw = obj.get("roleKo").and_then(Value::as_str).unwrap_or("");
                let hex_raw = obj.get("hex").and_then(Value::as_str).unwrap_or("");
                if !role_raw.trim().is_empty() && is_hex_color(hex_raw) {
                    let role_ko = bounded_text(obj.get("roleKo"), "컬러칩 이름", 40, true)?;
                    chips.push(StarterKitColorChip {
                        role_ko,
                        hex: hex_raw.to_ascii_uppercase(),
                    });
                }
            }
        }
        let Some(profile) = body.get("colorProfile").and_then(Value::as_str) else {
            return Err(ApiError::bad_request("컬러 프로필을 확인해 주세요."));
        };
        if !COLOR_PROFILES.contains(&profile) {
            return Err(ApiError::bad_request("컬러 프로필을 확인해 주세요."));
        }
        let work_title_raw = bounded_text(body.get("workTitle"), "작품명", 120, false)?;
        let brush_raw = bounded_text(body.get("brushSpecKo"), "브러시 규격", 300, false)?;
        let persp_raw = bounded_text(body.get("perspectiveGuideKo"), "투시 가이드", 300, false)?;
        let pack = PartyStarterKitPack {
            party_id: clean_id.clone(),
            work_title: if work_title_raw.is_empty() {
                "작품 스타일시트 인계 팩".to_string()
            } else {
                work_title_raw
            },
            canvas_width_px: width,
            dpi,
            color_profile: profile.to_string(),
            brush_spec_ko: if brush_raw.is_empty() {
                "주선 G펜 7px · 필압 기준 유지".to_string()
            } else {
                brush_raw
            },
            perspective_guide_ko: if persp_raw.is_empty() {
                "배경 투시 가이드 레이어 준수".to_string()
            } else {
                persp_raw
            },
            color_chips: if chips.is_empty() {
                vec![StarterKitColorChip {
                    role_ko: "기본 주선".to_string(),
                    hex: "#1C1917".to_string(),
                }]
            } else {
                chips
            },
            updated_at: now_iso(),
        };
        data.starter_kit_owners.insert(clean_id.clone(), actor);
        data.starter_kits.insert(clean_id.clone(), pack.clone());
        let evt = json!({
            "partyId": clean_id,
            "canvasWidthPx": pack.canvas_width_px,
            "dpi": pack.dpi,
        });
        Ok((json!(pack), evt))
    })?;

    runtime.emit("plaza.starter_kit_updated", evt_payload);
    Ok(no_store_json(201, &pack_val))
}

fn std_b64_nibble(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

/// 표준 Base64 디코더 (PSD `8BPS` 헤더 디코딩용, 공백·패딩 허용).
pub(crate) fn decode_standard_base64(input: &str) -> Option<Vec<u8>> {
    let mut vals = Vec::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_whitespace() || b == b'=' {
            continue;
        }
        vals.push(std_b64_nibble(b)?);
    }
    let mut out = Vec::with_capacity((vals.len() * 3) / 4);
    let mut idx = 0;
    while idx + 1 < vals.len() {
        let v0 = vals[idx];
        let v1 = vals[idx + 1];
        out.push((v0 << 2) | (v1 >> 4));
        if idx + 2 < vals.len() {
            let v2 = vals[idx + 2];
            out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            if idx + 3 < vals.len() {
                let v3 = vals[idx + 3];
                out.push(((v2 & 0x03) << 6) | v3);
            }
        }
        idx += 4;
    }
    Some(out)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ParsedPsdHeader {
    pub width_px: u32,
    pub height_px: u32,
    pub color_profile: &'static str,
}

/// PSD/PSB(`8BPS`) 바이너리 헤더(최소 26바이트)에서 가로·세로·컬러 모드를 추출한다.
pub(crate) fn parse_psd_header_base64(header_base64: &str) -> Option<ParsedPsdHeader> {
    let buf = decode_standard_base64(header_base64)?;
    if buf.len() < 26 || &buf[0..4] != b"8BPS" {
        return None;
    }
    let version = u16::from_be_bytes([buf[4], buf[5]]);
    if version != 1 && version != 2 {
        return None;
    }
    let height_px = u32::from_be_bytes([buf[14], buf[15], buf[16], buf[17]]);
    let width_px = u32::from_be_bytes([buf[18], buf[19], buf[20], buf[21]]);
    let color_mode = u16::from_be_bytes([buf[24], buf[25]]);
    if width_px == 0 || height_px == 0 {
        return None;
    }
    let color_profile = match color_mode {
        4 => "CMYK",
        1 => "Grayscale",
        _ => "sRGB",
    };
    Some(ParsedPsdHeader {
        width_px,
        height_px,
        color_profile,
    })
}

pub(super) fn handle_preflight_check(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let file_raw = bounded_text(body.get("fileName"), "파일명", 200, false)?;
    let file_name = if file_raw.is_empty() {
        "manuscript.clip".to_string()
    } else {
        file_raw
    };
    let header_b64 = body.get("headerBase64").and_then(Value::as_str);
    if header_b64.is_some_and(|h| h.len() > 65_536) {
        return Err(ApiError::bad_request("파일 헤더가 너무 커요."));
    }
    let party_raw = bounded_text(body.get("partyId"), "파티 식별자", 128, false)?;
    let party_id = if party_raw.is_empty() {
        "default-party".to_string()
    } else {
        party_raw
    };
    let kit = with_ledger(state, ledger, true, |data| {
        Ok(data
            .starter_kits
            .get(&party_id)
            .cloned()
            .unwrap_or_else(|| default_starter_kit(&party_id)))
    })?;

    let binary_parsed = header_b64
        .filter(|s| !s.is_empty())
        .and_then(parse_psd_header_base64);
    let reported_width = match body.get("reportedWidthPx") {
        None => None,
        Some(v) => Some(bounded_integer(Some(v), "가로 폭", 1, 100_000)? as u32),
    };
    let reported_height = match body.get("reportedHeightPx") {
        None => None,
        Some(v) => Some(bounded_integer(Some(v), "세로 폭", 1, 500_000)? as u32),
    };
    let detected_dpi = match body.get("reportedDpi") {
        None => None,
        Some(v) => Some(bounded_integer(Some(v), "해상도", 1, 2400)? as u32),
    };
    let reported_profile = match body.get("reportedColorProfile") {
        None => None,
        Some(Value::String(s)) if COLOR_PROFILES.contains(&s.as_str()) => Some(s.clone()),
        Some(_) => return Err(ApiError::bad_request("컬러 프로필을 확인해 주세요.")),
    };
    let detected_width = binary_parsed.as_ref().map(|p| p.width_px).or(reported_width);
    let detected_height = binary_parsed.as_ref().map(|p| p.height_px).or(reported_height);
    let detected_profile = binary_parsed
        .as_ref()
        .map(|p| p.color_profile.to_string())
        .or(reported_profile);

    let changed_layer_count = match body.get("changedLayerNames") {
        None => 0_usize,
        Some(Value::Array(arr)) if arr.len() <= 500 => arr
            .iter()
            .filter(|n| n.as_str().is_some_and(|s| !s.trim().is_empty()))
            .count(),
        Some(_) => {
            return Err(ApiError::bad_request(
                "변경 레이어 목록은 500개 이내로 입력해 주세요.",
            ));
        }
    };
    let unresolved_pins = match body.get("unresolvedMandatoryPinCount") {
        None => 0_u32,
        Some(v) => bounded_integer(Some(v), "미해결 필수 핀 수", 0, 100_000)? as u32,
    };

    let mut issues: Vec<Value> = Vec::new();
    let mut blocker_count = 0_usize;
    let mut push_issue = |code: &str, severity: &str, msg: String| {
        if severity == "blocker" {
            blocker_count += 1;
        }
        issues.push(json!({ "code": code, "severity": severity, "messageKo": msg }));
    };

    if detected_width.is_none() {
        push_issue(
            "missing_width",
            "blocker",
            "가로 폭을 확인할 수 없어요. 파일 헤더나 가로 폭을 함께 보내 주세요.".into(),
        );
    }
    if detected_dpi.is_none() {
        push_issue("missing_dpi", "blocker", "해상도(DPI)를 확인할 수 없어요.".into());
    }
    if detected_profile.is_none() {
        push_issue(
            "missing_color_profile",
            "blocker",
            "컬러 프로필을 확인할 수 없어요.".into(),
        );
    }
    if let Some(w) = detected_width.filter(|&w| w != kit.canvas_width_px) {
        push_issue(
            "width_mismatch",
            "blocker",
            format!("가로 폭 불일치: 파티 기준 {}px ↔ 제출 파일 {w}px", kit.canvas_width_px),
        );
    }
    if let Some(d) = detected_dpi.filter(|&d| d != kit.dpi) {
        push_issue(
            "dpi_mismatch",
            "warning",
            format!("해상도(DPI) 차이: 파티 기준 {}dpi ↔ 제출 파일 {d}dpi", kit.dpi),
        );
    }
    if let Some(prof) = detected_profile.as_deref().filter(|p| *p != kit.color_profile) {
        push_issue(
            "color_profile_mismatch",
            "blocker",
            format!("컬러 모드 이탈: 파티 기준 {} ↔ 제출 파일 {prof}", kit.color_profile),
        );
    }
    if changed_layer_count == 0 {
        push_issue(
            "no_changed_layers",
            "warning",
            "이전 버전 대비 변경된 수정 레이어 목록이 감지되지 않았어요.".into(),
        );
    }
    if unresolved_pins > 0 {
        push_issue(
            "unresolved_mandatory_pins",
            "blocker",
            format!("미해결 필수 수정 핀 {unresolved_pins}건이 남아 최종 승인이 잠겨요."),
        );
    }

    let passed = blocker_count == 0;
    let summary_ko = if passed {
        if issues.is_empty() {
            "원고 규격·컬러 모드·필수 수정 핀 검사를 모두 통과했어요.".to_string()
        } else {
            format!("필수 규격 통과 (참고 경고 {}건 확인 권장)", issues.len())
        }
    } else {
        format!("승인 보류: 필수 규격·수정 핀 미충족 {blocker_count}건")
    };

    runtime.emit(
        "plaza.preflight_checked",
        json!({ "fileName": file_name, "passed": passed, "issueCount": issues.len() }),
    );
    Ok(no_store_json(
        201,
        &json!({
            "passed": passed,
            "parsedFromBinary": binary_parsed.is_some(),
            "fileName": file_name,
            "expectedWidthPx": kit.canvas_width_px,
            "expectedDpi": kit.dpi,
            "expectedColorProfile": kit.color_profile,
            "detectedWidthPx": detected_width,
            "detectedHeightPx": detected_height,
            "detectedDpi": detected_dpi,
            "detectedColorProfile": detected_profile,
            "changedLayerCount": changed_layer_count,
            "unresolvedMandatoryPinCount": unresolved_pins,
            "issues": issues,
            "summaryKo": summary_ko,
        }),
    ))
}
