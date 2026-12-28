#![forbid(unsafe_code)]
//! 공유 3D 스테이지 엔트리 페이로드·복합 키·집계 예산 검증.
//!
//! TS 정본 `studio-crdt-root-schema-shared-3d-entry.ts`와 1:1 동등 계약을 구현한다.

use std::collections::BTreeSet;

use serde_json::Value;

use super::{
    decode_uri_component, encode_uri_component, format_js_number, is_bounded_studio_crdt_id,
    MAX_SAFE_INT_F64, MAX_SAFE_INT_U64,
};
use crate::pg_rw::creator::bg3d_bundle_contract::is_manifest_id;
use crate::pg_rw::creator::is_sha256_prefixed;
use crate::realtime::sio::room_types::utf16_len;

const STAGE_DOCUMENT_MAX_BYTES: usize = 8 * 1_024;
const STAGE_ENTRY_MAX_BYTES: usize = 12 * 1_024;
const STAGE_COLLECTION_MAX_BYTES: usize = 1_024 * 1_024;
const STAGE_PAGE_SIZE: usize = 64;
const RECEIPT_PAGE_SIZE: usize = 256;
const MAX_PAGE_COUNT: usize = 1_024;
const MAX_CHARACTERS: usize = 12;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Shared3dIdentity {
    pub(super) key: String,
    pub(super) page_id: String,
    pub(super) id: String,
}

#[derive(Debug, Clone)]
struct StagePlacement {
    position: [f64; 3],
    rotation_y: f64,
}

#[derive(Debug, Clone)]
struct StageCharacter {
    element_id: String,
    model_runtime_key: String,
    source_hash: String,
    placement: Option<StagePlacement>,
}

#[derive(Debug, Clone)]
struct StageDccSource {
    source_document_id: String,
    source_state_hash: String,
    source_workspace_hash: String,
    source_bridge_set_hash: String,
    source_command_count: u64,
    source_bridge_command_sequence: u64,
}

#[derive(Debug, Clone)]
pub(super) struct StageEntry {
    pub(super) id: String,
    capture_policy: &'static str,
    pub(super) background_bundle_id: String,
    background_source_hash: String,
    characters: Vec<StageCharacter>,
    dcc_source: Option<StageDccSource>,
}

pub(super) fn is_shared3d_safe_id(value: &str) -> bool {
    is_manifest_id(value)
        && !matches!(
            value.to_ascii_lowercase().as_str(),
            "__proto__" | "constructor" | "prototype"
        )
}

fn is_shared3d_hash(value: &str) -> bool {
    value.len() == 71 && is_sha256_prefixed(value)
}

fn has_shared3d_unsafe_text(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = ch as u32;
        cp <= 0x1f
            || (0x7f..=0x9f).contains(&cp)
            || (0x202a..=0x202e).contains(&cp)
            || (0x2066..=0x2069).contains(&cp)
    })
}

fn is_shared3d_provenance_text(value: &str) -> bool {
    let len = utf16_len(value);
    (1..=160).contains(&len) && !has_shared3d_unsafe_text(value)
}

pub(super) fn is_shared3d_runtime_key(value: &str, element_id: &str) -> bool {
    if value.len() > 200 {
        return false;
    }
    let Some(rest) = value.strip_prefix(element_id) else {
        return false;
    };
    let Some(hash) = rest.strip_prefix(':') else {
        return false;
    };
    is_manifest_id(element_id) && is_shared3d_hash(hash)
}

pub(super) fn encode_shared3d_composite_key(page_id: &str, id: &str) -> String {
    format!("{}:{}{}:{}", utf16_len(page_id), page_id, utf16_len(id), id)
}

fn read_composite_part(key: &str, byte_offset: usize) -> Option<(&str, usize)> {
    let slice = key.get(byte_offset..)?;
    let colon = slice.find(':')?;
    let len_tok = &slice[..colon];
    if len_tok.is_empty()
        || (len_tok.len() > 1 && len_tok.starts_with('0'))
        || !len_tok.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let expected_u16: usize = len_tok.parse().ok()?;
    if expected_u16 == 0 || expected_u16 > 160 {
        return None;
    }
    let content_start = byte_offset + colon + 1;
    let rest = key.get(content_start..)?;
    let mut acc_u16 = 0usize;
    let mut consumed_bytes = 0usize;
    for ch in rest.chars() {
        if acc_u16 == expected_u16 {
            break;
        }
        acc_u16 += ch.len_utf16();
        consumed_bytes += ch.len_utf8();
        if acc_u16 > expected_u16 {
            return None;
        }
    }
    if acc_u16 != expected_u16 {
        return None;
    }
    let end = content_start + consumed_bytes;
    Some((&key[content_start..end], end))
}

pub(super) fn parse_shared3d_composite_key(key: &str) -> Option<Shared3dIdentity> {
    let total_u16 = utf16_len(key);
    if !(5..=328).contains(&total_u16) {
        return None;
    }
    let (page_id, next) = read_composite_part(key, 0)?;
    let (id, end) = read_composite_part(key, next)?;
    if end != key.len() || !is_bounded_studio_crdt_id(page_id) || !is_shared3d_safe_id(id) {
        return None;
    }
    if encode_shared3d_composite_key(page_id, id) != key {
        return None;
    }
    Some(Shared3dIdentity {
        key: key.to_owned(),
        page_id: page_id.to_owned(),
        id: id.to_owned(),
    })
}

pub(super) fn shared3d_dynamic_root_name(prefix: &str, key: &str) -> String {
    format!("{prefix}{}", encode_uri_component(key))
}

pub(super) fn parse_dynamic_root_identity(root_name: &str, prefix: &str) -> Option<Shared3dIdentity> {
    let encoded = root_name.strip_prefix(prefix)?;
    if encoded.is_empty() {
        return None;
    }
    let key = decode_uri_component(encoded)?;
    if encode_uri_component(&key) != encoded {
        return None;
    }
    parse_shared3d_composite_key(&key)
}

fn parse_safe_u64_json(val: &Value) -> Option<u64> {
    if let Some(u) = val.as_u64() {
        return (u <= MAX_SAFE_INT_U64).then_some(u);
    }
    let f = val.as_f64()?;
    if f.is_finite() && f >= 0.0 && f.fract() == 0.0 && f <= MAX_SAFE_INT_F64 {
        Some(f as u64)
    } else {
        None
    }
}

fn parse_finite_range_json(val: &Value, min: f64, max: f64) -> Option<f64> {
    let f = val.as_f64()?;
    if f.is_finite() && f >= min && f <= max {
        Some(if f == 0.0 { 0.0 } else { f })
    } else {
        None
    }
}

fn parse_placement(val: &Value) -> Option<StagePlacement> {
    let obj = val.as_object()?;
    if obj.len() != 2 || !obj.contains_key("position") || !obj.contains_key("rotationY") {
        return None;
    }
    let pos = obj.get("position")?.as_array()?;
    if pos.len() != 3 {
        return None;
    }
    let x = parse_finite_range_json(&pos[0], -10.0, 10.0)?;
    let y = parse_finite_range_json(&pos[1], -10.0, 10.0)?;
    let z = parse_finite_range_json(&pos[2], -10.0, 10.0)?;
    let rotation_y = parse_finite_range_json(
        obj.get("rotationY")?,
        -std::f64::consts::PI,
        std::f64::consts::PI,
    )?;
    Some(StagePlacement {
        position: [x, y, z],
        rotation_y,
    })
}

fn push_json_str(out: &mut String, s: &str) {
    if let Ok(encoded) = serde_json::to_string(s) {
        out.push_str(&encoded);
    }
}

fn write_dcc_source_json(out: &mut String, dcc: &StageDccSource) {
    out.push_str(r#"{"sourceDocumentId":"#);
    push_json_str(out, &dcc.source_document_id);
    out.push_str(r#","sourceStateHash":"#);
    push_json_str(out, &dcc.source_state_hash);
    out.push_str(r#","sourceWorkspaceHash":"#);
    push_json_str(out, &dcc.source_workspace_hash);
    out.push_str(r#","sourceBridgeSetHash":"#);
    push_json_str(out, &dcc.source_bridge_set_hash);
    out.push_str(r#","sourceCommandCount":"#);
    out.push_str(&dcc.source_command_count.to_string());
    out.push_str(r#","sourceBridgeCommandSequence":"#);
    out.push_str(&dcc.source_bridge_command_sequence.to_string());
    out.push('}');
}

fn write_character_json(out: &mut String, ch: &StageCharacter, include_placement: bool) {
    out.push_str(r#"{"elementId":"#);
    push_json_str(out, &ch.element_id);
    out.push_str(r#","modelRuntimeKey":"#);
    push_json_str(out, &ch.model_runtime_key);
    out.push_str(r#","sourceHash":"#);
    push_json_str(out, &ch.source_hash);
    if include_placement {
        if let Some(p) = &ch.placement {
            out.push_str(r#","placement":{"position":["#);
            out.push_str(&format_js_number(p.position[0]));
            out.push(',');
            out.push_str(&format_js_number(p.position[1]));
            out.push(',');
            out.push_str(&format_js_number(p.position[2]));
            out.push_str(r#"],"rotationY":"#);
            out.push_str(&format_js_number(p.rotation_y));
            out.push('}');
        }
    }
    out.push('}');
}

fn write_stage_entry_json(out: &mut String, entry: &StageEntry) {
    out.push_str(r#"{"id":"#);
    push_json_str(out, &entry.id);
    out.push_str(r#","capturePolicy":"#);
    push_json_str(out, entry.capture_policy);
    out.push_str(r#","background":{"bundleId":"#);
    push_json_str(out, &entry.background_bundle_id);
    out.push_str(r#","sourceHash":"#);
    push_json_str(out, &entry.background_source_hash);
    out.push_str(r#"},"characters":["#);
    for (idx, ch) in entry.characters.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        write_character_json(out, ch, true);
    }
    out.push(']');
    if let Some(dcc) = &entry.dcc_source {
        out.push_str(r#","dccSource":"#);
        write_dcc_source_json(out, dcc);
    }
    out.push('}');
}

fn serialize_reference_only_doc(entry: &StageEntry) -> String {
    let mut out = String::with_capacity(256);
    out.push_str(r#"{"kind":"toonstudio.studio-shared-3d-stage","version":1,"authority":"page-background-with-linked-character-sources","capturePolicy":"#);
    push_json_str(&mut out, entry.capture_policy);
    out.push_str(r#","background":{"bundleId":"#);
    push_json_str(&mut out, &entry.background_bundle_id);
    out.push_str(r#","sourceHash":"#);
    push_json_str(&mut out, &entry.background_source_hash);
    out.push_str(r#"},"characters":["#);
    for (idx, ch) in entry.characters.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        write_character_json(&mut out, ch, false);
    }
    out.push(']');
    if let Some(dcc) = &entry.dcc_source {
        out.push_str(r#","dccSource":"#);
        write_dcc_source_json(&mut out, dcc);
    }
    out.push('}');
    out
}

pub(super) fn parse_canonical_stage_payload(raw: &str, stage_id: &str) -> Option<StageEntry> {
    if raw.is_empty() || raw.len() > STAGE_ENTRY_MAX_BYTES {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    let obj = val.as_object()?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "id" | "capturePolicy" | "background" | "characters" | "dccSource"
        )
    }) {
        return None;
    }
    let id = obj.get("id")?.as_str()?;
    if !is_shared3d_safe_id(id) || id != stage_id {
        return None;
    }
    let capture_policy = match obj.get("capturePolicy")?.as_str()? {
        "require-all-linked" => "require-all-linked",
        "background-only" => "background-only",
        _ => return None,
    };
    let bg = obj.get("background")?.as_object()?;
    if bg.len() != 2 || !bg.contains_key("bundleId") || !bg.contains_key("sourceHash") {
        return None;
    }
    let bg_bundle_id = bg.get("bundleId")?.as_str()?;
    let bg_source_hash = bg.get("sourceHash")?.as_str()?;
    if !is_shared3d_safe_id(bg_bundle_id) || !is_shared3d_hash(bg_source_hash) {
        return None;
    }
    let raw_chars = obj.get("characters")?.as_array()?;
    if raw_chars.len() > MAX_CHARACTERS
        || (capture_policy == "background-only" && !raw_chars.is_empty())
    {
        return None;
    }
    let mut characters = Vec::with_capacity(raw_chars.len());
    let mut seen_el = BTreeSet::new();
    for raw_ch in raw_chars {
        let ch = raw_ch.as_object()?;
        if ch.keys().any(|k| {
            !matches!(
                k.as_str(),
                "elementId" | "modelRuntimeKey" | "sourceHash" | "placement"
            )
        }) {
            return None;
        }
        let element_id = ch.get("elementId")?.as_str()?;
        let model_runtime_key = ch.get("modelRuntimeKey")?.as_str()?;
        let source_hash = ch.get("sourceHash")?.as_str()?;
        if !is_shared3d_safe_id(element_id)
            || !seen_el.insert(element_id)
            || !is_shared3d_runtime_key(model_runtime_key, element_id)
            || !is_shared3d_hash(source_hash)
        {
            return None;
        }
        let placement = match ch.get("placement") {
            None => None,
            Some(p) => Some(parse_placement(p)?),
        };
        characters.push(StageCharacter {
            element_id: element_id.to_owned(),
            model_runtime_key: model_runtime_key.to_owned(),
            source_hash: source_hash.to_owned(),
            placement,
        });
    }

    let dcc_source = match obj.get("dccSource") {
        None => None,
        Some(raw_dcc) => {
            let d = raw_dcc.as_object()?;
            if d.len() != 6
                || !d.contains_key("sourceDocumentId")
                || !d.contains_key("sourceStateHash")
                || !d.contains_key("sourceWorkspaceHash")
                || !d.contains_key("sourceBridgeSetHash")
                || !d.contains_key("sourceCommandCount")
                || !d.contains_key("sourceBridgeCommandSequence")
            {
                return None;
            }
            let doc_id = d.get("sourceDocumentId")?.as_str()?;
            let state_hash = d.get("sourceStateHash")?.as_str()?;
            let ws_hash = d.get("sourceWorkspaceHash")?.as_str()?;
            let bridge_hash = d.get("sourceBridgeSetHash")?.as_str()?;
            let cmd_count = parse_safe_u64_json(d.get("sourceCommandCount")?)?;
            let bridge_seq = parse_safe_u64_json(d.get("sourceBridgeCommandSequence")?)?;
            if !is_shared3d_provenance_text(doc_id)
                || !is_shared3d_provenance_text(state_hash)
                || !is_shared3d_hash(ws_hash)
                || !is_shared3d_provenance_text(bridge_hash)
            {
                return None;
            }
            Some(StageDccSource {
                source_document_id: doc_id.to_owned(),
                source_state_hash: state_hash.to_owned(),
                source_workspace_hash: ws_hash.to_owned(),
                source_bridge_set_hash: bridge_hash.to_owned(),
                source_command_count: cmd_count,
                source_bridge_command_sequence: bridge_seq,
            })
        }
    };

    let entry = StageEntry {
        id: id.to_owned(),
        capture_policy,
        background_bundle_id: bg_bundle_id.to_owned(),
        background_source_hash: bg_source_hash.to_owned(),
        characters,
        dcc_source,
    };
    if serialize_reference_only_doc(&entry).len() > STAGE_DOCUMENT_MAX_BYTES {
        return None;
    }
    let mut canonical = String::with_capacity(raw.len());
    write_stage_entry_json(&mut canonical, &entry);
    if canonical.len() > STAGE_ENTRY_MAX_BYTES || canonical != raw {
        return None;
    }
    Some(entry)
}

fn fnv1a_utf16_hex8(serialized: &str) -> String {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in serialized.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    format!("{hash:08x}")
}

fn base36_pad4(mut n: usize) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut buf = Vec::new();
    if n == 0 {
        buf.push(b'0');
    } else {
        while n > 0 {
            buf.push(DIGITS[n % 36]);
            n /= 36;
        }
        buf.reverse();
    }
    let mut s = String::from_utf8(buf).unwrap_or_default();
    while s.len() < 4 {
        s.insert(0, '0');
    }
    s
}

fn write_receipt_json(out: &mut String, element_id: &str, model_runtime_key: &str) {
    out.push_str(r#"{"elementId":"#);
    push_json_str(out, element_id);
    out.push_str(r#","modelRuntimeKey":"#);
    push_json_str(out, model_runtime_key);
    out.push('}');
}

pub(super) fn has_valid_aggregate(
    stages: &[(u64, StageEntry)],
    receipts: &[(String, String)],
) -> bool {
    if stages.is_empty() {
        return true;
    }
    let mut sorted: Vec<&(u64, StageEntry)> = stages.iter().collect();
    sorted.sort_by(|(lo, le), (ro, re)| {
        lo.cmp(ro)
            .then_with(|| le.id.encode_utf16().cmp(re.id.encode_utf16()))
    });
    let mut bundle_ids = BTreeSet::new();
    let mut char_auths: BTreeSet<(&str, &str)> = BTreeSet::new();
    for (_, entry) in &sorted {
        if !bundle_ids.insert(entry.background_bundle_id.as_str()) {
            return false;
        }
        for ch in &entry.characters {
            char_auths.insert((ch.element_id.as_str(), ch.model_runtime_key.as_str()));
        }
    }
    let mut ordered_receipts: Vec<(&str, &str)> = receipts
        .iter()
        .filter(|(el, rk)| char_auths.contains(&(el.as_str(), rk.as_str())))
        .map(|(el, rk)| (el.as_str(), rk.as_str()))
        .collect();
    ordered_receipts.sort_by(|(l, _), (r, _)| l.encode_utf16().cmp(r.encode_utf16()));

    let mut out = String::new();
    if sorted.len() <= STAGE_PAGE_SIZE {
        out.push_str(r#"{"kind":"toonstudio.studio-shared-3d-stage-collection","version":3,"authority":"page-shared-3d-stage-collection","stages":["#);
        for (idx, (_, entry)) in sorted.iter().enumerate() {
            if idx > 0 {
                out.push(',');
            }
            write_stage_entry_json(&mut out, entry);
        }
        out.push_str(r#"],"visibilityReceipts":["#);
        for (idx, &(el, rk)) in ordered_receipts.iter().enumerate() {
            if idx > 0 {
                out.push(',');
            }
            write_receipt_json(&mut out, el, rk);
        }
        out.push_str("]}");
    } else {
        if sorted.len().div_ceil(STAGE_PAGE_SIZE) > MAX_PAGE_COUNT
            || ordered_receipts.len().div_ceil(RECEIPT_PAGE_SIZE) > MAX_PAGE_COUNT
        {
            return false;
        }
        out.push_str(r#"{"kind":"toonstudio.studio-shared-3d-stage-collection","version":4,"authority":"page-shared-3d-stage-collection","stagePages":["#);
        for (page_idx, chunk) in sorted.chunks(STAGE_PAGE_SIZE).enumerate() {
            if page_idx > 0 {
                out.push(',');
            }
            let mut items_json = String::from("[");
            for (idx, (_, entry)) in chunk.iter().enumerate() {
                if idx > 0 {
                    items_json.push(',');
                }
                write_stage_entry_json(&mut items_json, entry);
            }
            items_json.push(']');
            let page_id = format!(
                "stage-page-{}-{}",
                base36_pad4(page_idx),
                fnv1a_utf16_hex8(&items_json)
            );
            out.push_str(r#"{"id":"#);
            push_json_str(&mut out, &page_id);
            out.push_str(r#","items":"#);
            out.push_str(&items_json);
            out.push('}');
            if out.len() > STAGE_COLLECTION_MAX_BYTES {
                return false;
            }
        }
        out.push_str(r#"],"visibilityReceiptPages":["#);
        for (page_idx, chunk) in ordered_receipts.chunks(RECEIPT_PAGE_SIZE).enumerate() {
            if page_idx > 0 {
                out.push(',');
            }
            let mut items_json = String::from("[");
            for (idx, &(el, rk)) in chunk.iter().enumerate() {
                if idx > 0 {
                    items_json.push(',');
                }
                write_receipt_json(&mut items_json, el, rk);
            }
            items_json.push(']');
            let page_id = format!(
                "receipt-page-{}-{}",
                base36_pad4(page_idx),
                fnv1a_utf16_hex8(&items_json)
            );
            out.push_str(r#"{"id":"#);
            push_json_str(&mut out, &page_id);
            out.push_str(r#","items":"#);
            out.push_str(&items_json);
            out.push('}');
            if out.len() > STAGE_COLLECTION_MAX_BYTES {
                return false;
            }
        }
        out.push_str("]}");
    }
    out.len() <= STAGE_COLLECTION_MAX_BYTES
}
