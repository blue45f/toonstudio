#![forbid(unsafe_code)]
//! `studio-bundle-source-credit.ts`, `studio-normal-lighting.ts`,
//! `studio-auto-color-layer-pair.ts` 1:1 Rust 포트.

use std::collections::BTreeSet;

use url::Url;

use crate::realtime::sio::room_types::{has_control_char, utf16_len};

use super::doc_model::YVal;
use super::primitives::{
    finite_number_in_range, has_only_json_keys, is_exact_json_object, is_hex_color_6,
    is_safe_integer_val, is_sha256_prefixed,
};

const STUDIO_BUNDLE_SOURCE_CREDIT_SCHEMA: &str = "toonstudio.bundle-source-credit.v1";
const STUDIO_BUNDLE_CC0_DEED: &str = "https://creativecommons.org/publicdomain/zero/1.0/";

pub fn is_exact_identifier_str(s: &str) -> bool {
    let len = utf16_len(s);
    len > 0 && len <= 160 && !s.trim().is_empty() && !has_control_char(s)
}

pub fn is_exact_identifier(v: &YVal) -> Option<&str> {
    let s = v.as_str()?;
    is_exact_identifier_str(s).then_some(s)
}

fn credit_safe_text(v: &YVal, max: usize) -> Option<&str> {
    let s = v.as_str()?;
    let len = utf16_len(s);
    if len == 0 || len > max || s != s.trim() || has_control_char(s) {
        return None;
    }
    Some(s)
}

fn parse_public_https(value: &str) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    (url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.query().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

fn is_lower_alnum_dash(s: &str, min_len: usize, max_len: usize) -> bool {
    let b = s.as_bytes();
    b.len() >= min_len
        && b.len() <= max_len
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn is_public_bundle_source_url(value: &str) -> bool {
    let Some(url) = parse_public_https(value) else {
        return false;
    };
    let Some(host) = url.host_str() else {
        return false;
    };
    let path = url.path();
    if let Some(sub) = host.strip_suffix(".itch.io") {
        if !is_lower_alnum_dash(sub, 1, 253) {
            return false;
        }
        let seg = path.strip_prefix('/').unwrap_or("");
        let seg = seg.strip_suffix('/').unwrap_or(seg);
        return is_lower_alnum_dash(seg, 1, 512)
            && !matches!(seg, "download" | "private" | "dashboard" | "api");
    }
    if host == "itch.io" {
        if let Some(rest) = path.strip_prefix("/b/") {
            let rest = rest.strip_suffix('/').unwrap_or(rest);
            if let Some((digits, slug)) = rest.split_once('/') {
                return !digits.is_empty()
                    && digits.bytes().all(|b| b.is_ascii_digit())
                    && is_lower_alnum_dash(slug, 1, 512);
            }
        }
    }
    false
}

fn is_valid_ledger_pack_id(s: &str) -> bool {
    if s == "rg-poly-food-pack" {
        return true;
    }
    let Some(rest) = s.strip_prefix("cbv1-") else {
        return false;
    };
    let bytes = rest.as_bytes();
    if bytes.len() < 5 || bytes.len() > 184 {
        return false;
    }
    bytes[0..3].iter().all(u8::is_ascii_digit)
        && bytes[3] == b'-'
        && bytes[4..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

pub fn is_valid_bundle_source_credit(value: &YVal) -> bool {
    let keys = &[
        "schema",
        "assetId",
        "ledgerPackId",
        "contentHash",
        "renderPath",
        "sourceUrl",
        "provider",
        "licenseId",
        "licenseUrl",
        "licenseName",
        "serve",
        "status",
        "commercialUse",
        "attributionRequired",
    ];
    if is_exact_json_object(value, keys).is_none()
        || value.obj_get("schema").and_then(YVal::as_str) != Some(STUDIO_BUNDLE_SOURCE_CREDIT_SCHEMA)
        || value.obj_get("serve").and_then(YVal::as_str) != Some("allow")
        || value.obj_get("commercialUse").and_then(YVal::as_bool) != Some(true)
        || value.obj_get("attributionRequired").and_then(YVal::as_bool) != Some(false)
    {
        return false;
    }
    let Some(asset_id) = value.obj_get("assetId").and_then(YVal::as_str) else {
        return false;
    };
    if !is_lower_alnum_dash(asset_id, 1, 200)
        || !value
            .obj_get("ledgerPackId")
            .and_then(YVal::as_str)
            .is_some_and(is_valid_ledger_pack_id)
        || !value
            .obj_get("contentHash")
            .and_then(YVal::as_str)
            .is_some_and(is_sha256_prefixed)
    {
        return false;
    }
    let Some(render_path) = value.obj_get("renderPath").and_then(YVal::as_str) else {
        return false;
    };
    let expected_prop = format!("/assets/studio/bundle-renders-v1/assets/{asset_id}/prop.webp");
    let expected_scene = format!("/assets/studio/bundle-scenes-v1/{asset_id}.webp");
    if utf16_len(render_path) > 512 || (render_path != expected_prop && render_path != expected_scene)
    {
        return false;
    }
    let Some(source_url) = value
        .obj_get("sourceUrl")
        .and_then(|v| credit_safe_text(v, 512))
    else {
        return false;
    };
    if !is_public_bundle_source_url(source_url)
        || value
            .obj_get("provider")
            .and_then(|v| credit_safe_text(v, 80))
            .is_none()
        || value
            .obj_get("licenseName")
            .and_then(|v| credit_safe_text(v, 160))
            .is_none()
    {
        return false;
    }
    let Some(license_id) = value
        .obj_get("licenseId")
        .and_then(|v| credit_safe_text(v, 160))
    else {
        return false;
    };
    let license_url = match value.obj_get("licenseUrl") {
        Some(YVal::Null) => None,
        Some(other) => {
            let Some(u) = credit_safe_text(other, 512) else {
                return false;
            };
            if parse_public_https(u).is_none() {
                return false;
            }
            Some(u)
        }
        None => return false,
    };
    let Some(status) = value.obj_get("status").and_then(YVal::as_str) else {
        return false;
    };
    if !matches!(status, "licensed" | "public-domain") {
        return false;
    }
    let cc0 = license_id.eq_ignore_ascii_case("cc0-1.0");
    cc0 == (status == "public-domain") && (!cc0 || license_url == Some(STUDIO_BUNDLE_CC0_DEED))
}

pub fn is_normal_lighting_id(v: &YVal) -> Option<&str> {
    let s = v.as_str()?;
    let len = utf16_len(s);
    (len > 0 && len <= 200).then_some(s)
}

fn is_valid_normal_light(light: &YVal) -> Option<&str> {
    let le = light.as_object()?;
    let allowed = &[
        "id",
        "kind",
        "enabled",
        "color",
        "intensity",
        "azimuth",
        "elevation",
        "x",
        "y",
        "height",
        "targetX",
        "targetY",
        "range",
        "cone",
        "backlightStrength",
        "rimStrength",
        "rimPower",
    ];
    if !has_only_json_keys(le, allowed) {
        return None;
    }
    let lid = light.obj_get("id").and_then(is_normal_lighting_id)?;
    let ok = matches!(
        light.obj_get("kind").and_then(YVal::as_str),
        Some("directional" | "point" | "spot")
    ) && light.obj_get("enabled").and_then(YVal::as_bool).is_some()
        && light
            .obj_get("color")
            .and_then(YVal::as_str)
            .is_some_and(|c| is_hex_color_6(c, true))
        && light
            .obj_get("intensity")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 4.0))
        && light
            .obj_get("azimuth")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 360.0))
        && light
            .obj_get("elevation")
            .is_some_and(|v| finite_number_in_range(v, -90.0, 90.0))
        && light
            .obj_get("x")
            .is_some_and(|v| finite_number_in_range(v, -100.0, 200.0))
        && light
            .obj_get("y")
            .is_some_and(|v| finite_number_in_range(v, -100.0, 200.0))
        && light
            .obj_get("height")
            .is_some_and(|v| finite_number_in_range(v, -200.0, 200.0))
        && light
            .obj_get("targetX")
            .is_some_and(|v| finite_number_in_range(v, -100.0, 200.0))
        && light
            .obj_get("targetY")
            .is_some_and(|v| finite_number_in_range(v, -100.0, 200.0))
        && light
            .obj_get("range")
            .is_some_and(|v| finite_number_in_range(v, 1.0, 400.0))
        && light
            .obj_get("cone")
            .is_some_and(|v| finite_number_in_range(v, 5.0, 85.0))
        && light
            .obj_get("backlightStrength")
            .is_none_or(|v| finite_number_in_range(v, 0.0, 2.0))
        && light
            .obj_get("rimStrength")
            .is_none_or(|v| finite_number_in_range(v, 0.0, 2.0))
        && light
            .obj_get("rimPower")
            .is_none_or(|v| finite_number_in_range(v, 1.0, 16.0));
    ok.then_some(lid)
}

fn is_valid_cel_settings(cel: &YVal) -> bool {
    let cel_keys = &[
        "enabled",
        "shadowThreshold",
        "highlightThreshold",
        "smoothness",
        "cleanup",
        "shadowColor",
        "highlightColor",
        "gamma",
        "gain",
        "mix",
    ];
    if is_exact_json_object(cel, cel_keys).is_none() {
        return false;
    }
    let (Some(st), Some(ht)) = (
        cel.obj_get("shadowThreshold").and_then(YVal::as_f64),
        cel.obj_get("highlightThreshold").and_then(YVal::as_f64),
    ) else {
        return false;
    };
    cel.obj_get("enabled").and_then(YVal::as_bool).is_some()
        && st.is_finite()
        && (0.0..=1.0).contains(&st)
        && ht.is_finite()
        && (0.0..=1.0).contains(&ht)
        && st < ht
        && cel
            .obj_get("smoothness")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 0.5))
        && cel
            .obj_get("cleanup")
            .and_then(is_safe_integer_val)
            .is_some_and(|n| (0..=8).contains(&n))
        && cel
            .obj_get("shadowColor")
            .and_then(YVal::as_str)
            .is_some_and(|c| is_hex_color_6(c, true))
        && cel
            .obj_get("highlightColor")
            .and_then(YVal::as_str)
            .is_some_and(|c| is_hex_color_6(c, true))
        && cel
            .obj_get("gamma")
            .is_some_and(|v| finite_number_in_range(v, 0.25, 4.0))
        && cel
            .obj_get("gain")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 4.0))
        && cel
            .obj_get("mix")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 1.0))
}

pub fn is_valid_normal_lighting_document(value: &YVal) -> bool {
    let keys = &[
        "kind",
        "version",
        "settings",
        "sourceLayerId",
        "normalLayerId",
        "outputLayerIds",
        "output",
    ];
    if is_exact_json_object(value, keys).is_none()
        || value.obj_get("kind").and_then(YVal::as_str) != Some("studio-normal-lighting")
        || value.obj_get("version").and_then(is_safe_integer_val) != Some(1)
    {
        return false;
    }
    let Some(settings) = value.obj_get("settings") else {
        return false;
    };
    let Some(s_entries) = settings.as_object() else {
        return false;
    };
    if !has_only_json_keys(s_entries, &["lights", "ambient", "ambientColor", "convention", "cel"])
        || !settings
            .obj_get("ambient")
            .is_some_and(|v| finite_number_in_range(v, 0.0, 2.0))
        || !settings
            .obj_get("ambientColor")
            .and_then(YVal::as_str)
            .is_some_and(|c| is_hex_color_6(c, true))
        || !matches!(
            settings.obj_get("convention").and_then(YVal::as_str),
            Some("opengl" | "directx")
        )
        || settings.obj_get("cel").is_some_and(|c| !is_valid_cel_settings(c))
    {
        return false;
    }
    let Some(lights) = settings.obj_get("lights").and_then(YVal::as_array) else {
        return false;
    };
    if lights.len() > 8 {
        return false;
    }
    let mut light_ids = BTreeSet::new();
    for light in lights {
        let Some(lid) = is_valid_normal_light(light) else {
            return false;
        };
        if !light_ids.insert(lid) {
            return false;
        }
    }
    let Some(source_id) = value.obj_get("sourceLayerId").and_then(is_normal_lighting_id) else {
        return false;
    };
    let normal_id = match value.obj_get("normalLayerId") {
        Some(YVal::Null) => None,
        Some(other) => {
            let Some(nid) = is_normal_lighting_id(other) else {
                return false;
            };
            Some(nid)
        }
        None => return false,
    };
    let Some(output) = value.obj_get("output").and_then(YVal::as_str) else {
        return false;
    };
    if !matches!(output, "bake" | "layers") {
        return false;
    }
    let Some(out_ids) = value.obj_get("outputLayerIds").and_then(YVal::as_array) else {
        return false;
    };
    if (output == "bake" && !out_ids.is_empty()) || (output == "layers" && out_ids.len() != 2) {
        return false;
    }
    let mut refs = BTreeSet::from([source_id]);
    if let Some(nid) = normal_id {
        if !refs.insert(nid) {
            return false;
        }
    }
    for oid in out_ids {
        let Some(s) = is_normal_lighting_id(oid) else {
            return false;
        };
        if !refs.insert(s) {
            return false;
        }
    }
    true
}

pub fn is_valid_auto_color_layer_pair(value: &YVal) -> bool {
    let Some(version) = value.obj_get("version").and_then(is_safe_integer_val) else {
        return false;
    };
    let keys: &[&str] = match version {
        1 => &["kind", "version", "sourceLayerId", "baseLayerId", "lineartLayerId", "role"],
        2 => &[
            "kind",
            "version",
            "sourceLayerId",
            "baseLayerId",
            "lineartLayerId",
            "role",
            "backgroundLayerId",
        ],
        _ => return false,
    };
    if is_exact_json_object(value, keys).is_none()
        || value.obj_get("kind").and_then(YVal::as_str) != Some("studio-auto-color-layer-pair")
    {
        return false;
    }
    let (Some(src), Some(base), Some(line), Some(role)) = (
        value.obj_get("sourceLayerId").and_then(is_exact_identifier),
        value.obj_get("baseLayerId").and_then(is_exact_identifier),
        value.obj_get("lineartLayerId").and_then(is_exact_identifier),
        value.obj_get("role").and_then(YVal::as_str),
    ) else {
        return false;
    };
    if !(role == "color" || role == "lineart" || (version == 2 && role == "background")) {
        return false;
    }
    let mut ids = BTreeSet::from([src, base, line]);
    if ids.len() != 3 {
        return false;
    }
    if version == 2 {
        let Some(bg) = value.obj_get("backgroundLayerId").and_then(is_exact_identifier) else {
            return false;
        };
        if !ids.insert(bg) {
            return false;
        }
    }
    true
}

pub fn auto_color_pair_matches_element(element_id: &str, pair: &YVal) -> bool {
    if !is_valid_auto_color_layer_pair(pair) {
        return false;
    }
    match pair.obj_get("role").and_then(YVal::as_str) {
        Some("color") => pair.obj_get("baseLayerId").and_then(YVal::as_str) == Some(element_id),
        Some("lineart") => pair.obj_get("lineartLayerId").and_then(YVal::as_str) == Some(element_id),
        Some("background") => {
            pair.obj_get("backgroundLayerId").and_then(YVal::as_str) == Some(element_id)
        }
        _ => false,
    }
}
