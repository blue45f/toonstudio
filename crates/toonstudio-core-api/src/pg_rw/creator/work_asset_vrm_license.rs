#![forbid(unsafe_code)]
//! VRM 0.x / 1.0 라이선스 메타데이터 검증, `project-archive-redistribution` 정책 판정 및 번들 VRM SHA-256 레지스트리.

use std::collections::BTreeSet;

use serde_json::Value;
use url::Url;

const VRM1_PUBLIC_LICENSE_URL: &str = "https://vrm.dev/licenses/1.0/";
const CC0_1_LICENSE_URL: &str = "https://creativecommons.org/publicdomain/zero/1.0/";
const CC_BY_4_LICENSE_URL: &str = "https://creativecommons.org/licenses/by/4.0/";
const CC_BY_NC_4_LICENSE_URL: &str = "https://creativecommons.org/licenses/by-nc/4.0/";

const MAX_META_JSON_BYTES: usize = 64 * 1024;
const MAX_META_DEPTH: usize = 8;
const MAX_META_CONTAINERS: usize = 64;
const MAX_META_ENTRIES: usize = 256;
const MAX_META_ARRAY_ITEMS: usize = 128;
const MAX_META_STRING_BYTES: usize = 4 * 1024;
const MAX_META_KEY_BYTES: usize = 256;
const MAX_META_AUTHORS: usize = 32;

const LEGACY_LICENSE_NAMES: [&str; 9] = [
    "Redistribution_Prohibited",
    "CC0",
    "CC_BY",
    "CC_BY_NC",
    "CC_BY_SA",
    "CC_BY_NC_SA",
    "CC_BY_ND",
    "CC_BY_NC_ND",
    "Other",
];

#[derive(Debug, Clone)]
pub struct VrmLicenseReceipt {
    pub conformant: bool,
    pub title: Option<String>,
    pub authors: Vec<String>,
    pub license_identifier: Option<String>,
    pub license_url: Option<String>,
    pub additional_license_url: Option<String>,
    pub additional_permission_url: Option<String>,
    pub third_party_licenses: Option<String>,
    pub avatar_permission: &'static str,
    pub modification: &'static str,
    pub redistribution: &'static str,
    pub credit: &'static str,
    pub share_alike: &'static str,
    pub violent: &'static str,
    pub sexual: &'static str,
    pub political_or_religious: &'static str,
    pub antisocial_or_hate: &'static str,
}

fn is_disallowed_display_char(ch: char) -> bool {
    let cp = ch as u32;
    cp <= 0x1f || (0x7f..=0x9f).contains(&cp) || matches!(cp, 0x200b..=0x200f | 0x202a..=0x202e | 0x2060..=0x206f | 0xfeff)
}

fn normalize_display_text(val: Option<&Value>) -> Option<String> {
    let raw = val?.as_str()?;
    if raw.chars().any(is_disallowed_display_char) {
        return None;
    }
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() || collapsed.len() > 512 {
        return None;
    }
    Some(collapsed)
}

fn normalize_http_url(val: Option<&Value>) -> Option<String> {
    let trimmed = val?.as_str()?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut parsed = Url::parse(trimmed).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    parsed.set_fragment(None);
    let out = parsed.to_string();
    (out.len() <= 2_048).then_some(out)
}

fn inspect_meta_budget(root: &Value) -> Result<(), &'static str> {
    let mut stack = vec![(root, 0usize)];
    let mut containers = 0usize;
    let mut entries = 0usize;
    let mut bytes = 0usize;
    while let Some((val, depth)) = stack.pop() {
        if depth > MAX_META_DEPTH {
            return Err("metadata-budget-exceeded");
        }
        match val {
            Value::Null => bytes += 4,
            Value::Bool(b) => bytes += if *b { 4 } else { 5 },
            Value::Number(n) => {
                if !n.as_f64().is_some_and(f64::is_finite) {
                    return Err("metadata-not-json");
                }
                bytes += n.to_string().len();
            }
            Value::String(s) => {
                if s.len() > MAX_META_STRING_BYTES {
                    return Err("metadata-budget-exceeded");
                }
                bytes += s.len() + 2;
            }
            Value::Array(arr) => {
                containers += 1;
                if containers > MAX_META_CONTAINERS || arr.len() > MAX_META_ARRAY_ITEMS {
                    return Err("metadata-budget-exceeded");
                }
                entries += arr.len();
                bytes += 2 + arr.len().saturating_sub(1);
                for item in arr {
                    stack.push((item, depth + 1));
                }
            }
            Value::Object(map) => {
                containers += 1;
                if containers > MAX_META_CONTAINERS || map.len() > MAX_META_ENTRIES {
                    return Err("metadata-budget-exceeded");
                }
                entries += map.len();
                bytes += 2 + map.len().saturating_sub(1);
                for (k, v) in map {
                    if k.len() > MAX_META_KEY_BYTES {
                        return Err("metadata-budget-exceeded");
                    }
                    bytes += k.len() + 3;
                    stack.push((v, depth + 1));
                }
            }
        }
        if entries > MAX_META_ENTRIES || bytes > MAX_META_JSON_BYTES {
            return Err("metadata-budget-exceeded");
        }
    }
    Ok(())
}

fn opt_url(meta: &serde_json::Map<String, Value>, key: &str, err: &mut bool) -> Option<String> {
    let raw = meta.get(key)?;
    let parsed = normalize_http_url(Some(raw));
    if parsed.is_none() {
        *err = true;
    }
    parsed
}

fn opt_enum<'a>(
    meta: &'a serde_json::Map<String, Value>,
    key: &str,
    allowed: &[&str],
    err: &mut bool,
) -> Option<&'a str> {
    let raw = meta.get(key)?;
    let Some(s) = raw.as_str() else {
        *err = true;
        return None;
    };
    if !allowed.contains(&s) {
        *err = true;
        return None;
    }
    Some(s)
}

fn opt_bool(meta: &serde_json::Map<String, Value>, key: &str, err: &mut bool) -> Option<bool> {
    let raw = meta.get(key)?;
    match raw.as_bool() {
        Some(b) => Some(b),
        None => {
            *err = true;
            None
        }
    }
}

fn validate_third_party_text(meta: &serde_json::Map<String, Value>, err: &mut bool) -> Option<String> {
    let raw = meta.get("thirdPartyLicenses")?;
    let Some(s) = raw.as_str() else {
        *err = true;
        return None;
    };
    let trimmed = s.replace("\r\n", "\n").replace('\r', "\n").trim().to_string();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.chars().any(|ch| {
        let cp = ch as u32;
        (cp <= 0x1f && cp != 0x09 && cp != 0x0a)
            || (0x7f..=0x9f).contains(&cp)
            || matches!(cp, 0x200b..=0x200f | 0x202a..=0x202e | 0x2060..=0x206f | 0xfeff)
    }) {
        *err = true;
        return None;
    }
    Some(trimmed)
}

fn build_vrm0_receipt(meta: &serde_json::Map<String, Value>) -> VrmLicenseReceipt {
    let mut has_error = false;
    let title = match meta.get("title") {
        None => None,
        Some(v) => {
            let t = normalize_display_text(Some(v));
            if t.is_none() {
                has_error = true;
            }
            t
        }
    };
    let author = match meta.get("author") {
        None => None,
        Some(v) => {
            let a = normalize_display_text(Some(v));
            if a.is_none() {
                has_error = true;
            }
            a
        }
    };
    let license_name = opt_enum(meta, "licenseName", &LEGACY_LICENSE_NAMES, &mut has_error);
    let avatar_raw = opt_enum(
        meta,
        "allowedUserName",
        &["OnlyAuthor", "ExplicitlyLicensedPerson", "Everyone"],
        &mut has_error,
    );
    let commercial_raw = opt_enum(meta, "commercialUssageName", &["Allow", "Disallow"], &mut has_error);
    let violent_raw = opt_enum(meta, "violentUssageName", &["Allow", "Disallow"], &mut has_error);
    let sexual_raw = opt_enum(meta, "sexualUssageName", &["Allow", "Disallow"], &mut has_error);
    let other_license_url = opt_url(meta, "otherLicenseUrl", &mut has_error);
    let other_permission_url = opt_url(meta, "otherPermissionUrl", &mut has_error);
    let is_nc = matches!(license_name, Some("CC_BY_NC" | "CC_BY_NC_SA" | "CC_BY_NC_ND"));
    if commercial_raw == Some("Allow") && is_nc {
        has_error = true;
    }
    let (mut modification, mut redistribution, mut credit, mut share_alike) =
        ("unknown", "unknown", "unknown", "unknown");
    match license_name {
        Some("Redistribution_Prohibited") => {
            redistribution = "disallow";
        }
        Some("CC0") => {
            modification = "allow-modification-redistribution";
            redistribution = "allow";
            credit = "unnecessary";
            share_alike = "not-required";
        }
        Some(name) if name.starts_with("CC_BY") => {
            modification = if name.ends_with("_ND") {
                "prohibited"
            } else {
                "allow-modification-redistribution"
            };
            redistribution = "allow";
            credit = "required";
            share_alike = if name.ends_with("_SA") {
                "required"
            } else {
                "not-required"
            };
        }
        _ => {}
    }
    let flag = |v: Option<&str>| match v {
        Some("Allow") => "allow",
        Some("Disallow") => "disallow",
        _ => "unknown",
    };
    VrmLicenseReceipt {
        conformant: !has_error,
        title,
        authors: author.into_iter().collect(),
        license_identifier: license_name.map(str::to_string),
        license_url: if license_name == Some("Other") {
            other_license_url.clone()
        } else {
            None
        },
        additional_license_url: other_license_url,
        additional_permission_url: other_permission_url,
        third_party_licenses: None,
        avatar_permission: match avatar_raw {
            Some("OnlyAuthor") => "only-author",
            Some("ExplicitlyLicensedPerson") => "only-separately-licensed-person",
            Some("Everyone") => "everyone",
            _ => "unknown",
        },
        modification,
        redistribution,
        credit,
        share_alike,
        violent: flag(violent_raw),
        sexual: flag(sexual_raw),
        political_or_religious: "unknown",
        antisocial_or_hate: "unknown",
    }
}

fn build_vrm1_receipt(
    ext: &serde_json::Map<String, Value>,
    meta: &serde_json::Map<String, Value>,
) -> VrmLicenseReceipt {
    let mut has_error = false;
    let title = normalize_display_text(meta.get("name"));
    if title.is_none() {
        has_error = true;
    }
    let mut authors = Vec::new();
    match meta.get("authors").and_then(Value::as_array) {
        Some(arr) if !arr.is_empty() && arr.len() <= MAX_META_AUTHORS => {
            for item in arr {
                match normalize_display_text(Some(item)) {
                    Some(a) => authors.push(a),
                    None => has_error = true,
                }
            }
        }
        _ => has_error = true,
    }
    let license_url = normalize_http_url(meta.get("licenseUrl"));
    if license_url.is_none() {
        has_error = true;
    }
    if ext.get("specVersion").and_then(Value::as_str) != Some("1.0") {
        has_error = true;
    }
    let _ = opt_enum(
        meta,
        "commercialUsage",
        &["personalNonProfit", "personalProfit", "corporation"],
        &mut has_error,
    );
    let mod_raw = opt_enum(
        meta,
        "modification",
        &["prohibited", "allowModification", "allowModificationRedistribution"],
        &mut has_error,
    );
    let redist_raw = opt_bool(meta, "allowRedistribution", &mut has_error);
    let credit_raw = opt_enum(meta, "creditNotation", &["required", "unnecessary"], &mut has_error);
    let violent_raw = opt_bool(meta, "allowExcessivelyViolentUsage", &mut has_error);
    let sexual_raw = opt_bool(meta, "allowExcessivelySexualUsage", &mut has_error);
    let avatar_raw = opt_enum(
        meta,
        "avatarPermission",
        &["onlyAuthor", "onlySeparatelyLicensedPerson", "everyone"],
        &mut has_error,
    );
    let pol_raw = opt_bool(meta, "allowPoliticalOrReligiousUsage", &mut has_error);
    let hate_raw = opt_bool(meta, "allowAntisocialOrHateUsage", &mut has_error);
    let third_party = validate_third_party_text(meta, &mut has_error);
    let other_url = opt_url(meta, "otherLicenseUrl", &mut has_error);

    let cc_override = if license_url.as_deref() == Some(VRM1_PUBLIC_LICENSE_URL) {
        match other_url.as_deref() {
            Some(CC0_1_LICENSE_URL) => Some(("CC0", CC0_1_LICENSE_URL, "allow-modification-redistribution", "allow", "unnecessary")),
            Some(CC_BY_4_LICENSE_URL) => Some(("CC_BY", CC_BY_4_LICENSE_URL, "allow-modification-redistribution", "allow", "required")),
            Some(CC_BY_NC_4_LICENSE_URL) => Some(("CC_BY_NC", CC_BY_NC_4_LICENSE_URL, "allow-modification-redistribution", "allow", "required")),
            _ => None,
        }
    } else {
        None
    };

    let bool_flag = |present: bool, val: Option<bool>| match (present, val) {
        (false, _) => "disallow",
        (true, Some(true)) => "allow",
        (true, Some(false)) => "disallow",
        (true, None) => "unknown",
    };

    VrmLicenseReceipt {
        conformant: !has_error,
        title,
        authors,
        license_identifier: cc_override
            .map(|c| c.0.to_string())
            .or_else(|| (license_url.as_deref() == Some(VRM1_PUBLIC_LICENSE_URL)).then(|| "VRM-Public-License-1.0".to_string())),
        license_url: cc_override.map(|c| c.1.to_string()).or(license_url),
        additional_license_url: if cc_override.is_some() { None } else { other_url },
        additional_permission_url: None,
        third_party_licenses: third_party,
        avatar_permission: if !meta.contains_key("avatarPermission") {
            "only-author"
        } else {
            match avatar_raw {
                Some("onlyAuthor") => "only-author",
                Some("onlySeparatelyLicensedPerson") => "only-separately-licensed-person",
                Some("everyone") => "everyone",
                _ => "unknown",
            }
        },
        modification: cc_override.map(|c| c.2).unwrap_or_else(|| {
            if !meta.contains_key("modification") {
                "prohibited"
            } else {
                match mod_raw {
                    Some("prohibited") => "prohibited",
                    Some("allowModification") => "allow-modification",
                    Some("allowModificationRedistribution") => "allow-modification-redistribution",
                    _ => "unknown",
                }
            }
        }),
        redistribution: cc_override.map(|c| c.3).unwrap_or_else(|| {
            if !meta.contains_key("allowRedistribution") {
                "disallow"
            } else {
                match redist_raw {
                    Some(true) => "allow",
                    Some(false) => "disallow",
                    None => "unknown",
                }
            }
        }),
        credit: cc_override.map(|c| c.4).unwrap_or_else(|| {
            if !meta.contains_key("creditNotation") {
                "required"
            } else {
                match credit_raw {
                    Some("required") => "required",
                    Some("unnecessary") => "unnecessary",
                    _ => "unknown",
                }
            }
        }),
        share_alike: "not-required",
        violent: bool_flag(meta.contains_key("allowExcessivelyViolentUsage"), violent_raw),
        sexual: bool_flag(meta.contains_key("allowExcessivelySexualUsage"), sexual_raw),
        political_or_religious: bool_flag(meta.contains_key("allowPoliticalOrReligiousUsage"), pol_raw),
        antisocial_or_hate: bool_flag(meta.contains_key("allowAntisocialOrHateUsage"), hate_raw),
    }
}

pub fn parse_vrm_license_metadata(glb_doc: &Value) -> Result<VrmLicenseReceipt, &'static str> {
    let ext = glb_doc
        .get("extensions")
        .and_then(Value::as_object)
        .ok_or("missing-metadata")?;
    let has_vrm0 = ext.contains_key("VRM");
    let has_vrm1 = ext.contains_key("VRMC_vrm");
    if has_vrm0 && has_vrm1 {
        return Err("ambiguous-metadata");
    }
    if has_vrm1 {
        let vrm1 = ext.get("VRMC_vrm").and_then(Value::as_object).ok_or("unsafe-container")?;
        let meta_val = vrm1.get("meta").ok_or("missing-metadata")?;
        let meta = meta_val.as_object().ok_or("unsafe-container")?;
        inspect_meta_budget(meta_val)?;
        return Ok(build_vrm1_receipt(vrm1, meta));
    }
    if has_vrm0 {
        let vrm0 = ext.get("VRM").and_then(Value::as_object).ok_or("unsafe-container")?;
        let meta_val = vrm0.get("meta").ok_or("missing-metadata")?;
        let meta = meta_val.as_object().ok_or("unsafe-container")?;
        inspect_meta_budget(meta_val)?;
        return Ok(build_vrm0_receipt(meta));
    }
    Err("missing-metadata")
}

pub fn is_valid_archive_rights_receipt(val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    if obj.get("schema").and_then(Value::as_str) != Some("toonstudio.vrm-project-archive-use-context")
        || obj.get("version").and_then(Value::as_u64) != Some(1)
        || obj.get("confirmedByUser").and_then(Value::as_bool) != Some(true)
    {
        return false;
    }
    let Some(actor) = obj.get("actorIdentity").and_then(Value::as_object) else {
        return false;
    };
    let actor_ok = actor.get("verification").and_then(Value::as_str) == Some("user-attested")
        && actor
            .get("avatarPermissionBasis")
            .and_then(Value::as_str)
            .is_some_and(|b| matches!(b, "author" | "separately-licensed-person" | "other" | "unknown"));
    let Some(attr) = obj.get("attribution").and_then(Value::as_object) else {
        return false;
    };
    let attr_texts = attr.get("exactTexts").and_then(Value::as_array);
    let attr_ok = attr.get("verification").and_then(Value::as_str) == Some("user-attested")
        && attr.get("commitment").and_then(Value::as_str) == Some("retain-exact-embedded-text-unchanged")
        && attr_texts.is_some_and(|arr| {
            if arr.len() > 512 {
                return false;
            }
            let mut seen = BTreeSet::new();
            arr.iter().all(|item| {
                let Some(s) = item.as_str() else {
                    return false;
                };
                if s.chars().count() > 160 || !seen.insert(s) {
                    return false;
                }
                if s.is_empty() {
                    return true;
                }
                !s.chars().any(is_disallowed_display_char)
                    && s.split_whitespace().collect::<Vec<_>>().join(" ") == s
            })
        });
    let Some(content) = obj.get("content").and_then(Value::as_object) else {
        return false;
    };
    let content_ok = [
        "excessivelyViolent",
        "excessivelySexual",
        "politicalOrReligious",
        "antisocialOrHate",
    ]
    .iter()
    .all(|k| {
        content
            .get(*k)
            .and_then(Value::as_str)
            .is_some_and(|v| matches!(v, "absent" | "present" | "unknown"))
    });
    actor_ok && attr_ok && content_ok
}

fn bounded_attribution(receipt: &VrmLicenseReceipt) -> Option<String> {
    if receipt.credit == "unnecessary" {
        return Some(String::new());
    }
    if receipt.credit != "required" || receipt.authors.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    if let Some(t) = receipt.title.as_deref().filter(|s| !s.is_empty()) {
        parts.push(t.to_string());
    }
    parts.push(receipt.authors.join(", "));
    if let Some(id) = receipt.license_identifier.as_deref().filter(|s| !s.is_empty()) {
        parts.push(id.to_string());
    }
    if let Some(url) = receipt.license_url.as_deref().filter(|s| !s.is_empty()) {
        parts.push(url.to_string());
    }
    let joined = parts.join(" · ").split_whitespace().collect::<Vec<_>>().join(" ");
    (!joined.is_empty() && joined.chars().count() <= 160).then_some(joined)
}

/// `studioVrmProjectArchiveActionContext` + `evaluateStudioVrmLicenseAction(..., "project-archive-redistribution")`.
pub fn is_archive_redistribution_authorized(
    receipt: &VrmLicenseReceipt,
    rights: &Value,
    contains_modified_model: bool,
) -> bool {
    if !receipt.conformant
        || matches!(receipt.license_identifier.as_deref(), None | Some("Other"))
        || receipt.additional_license_url.is_some()
        || receipt.additional_permission_url.is_some()
        || receipt.third_party_licenses.is_some()
    {
        return false;
    }
    if !is_valid_archive_rights_receipt(rights) {
        return false;
    }
    let actor = rights
        .pointer("/actorIdentity/avatarPermissionBasis")
        .and_then(Value::as_str)
        .unwrap_or("unknown");
    let avatar_ok = match receipt.avatar_permission {
        "everyone" => actor != "unknown",
        "only-author" => actor == "author",
        "only-separately-licensed-person" => actor == "separately-licensed-person",
        _ => false,
    };
    if !avatar_ok || receipt.redistribution != "allow" {
        return false;
    }
    if contains_modified_model && receipt.modification != "allow-modification-redistribution" {
        return false;
    }
    let checks = [
        ("excessivelyViolent", receipt.violent),
        ("excessivelySexual", receipt.sexual),
        ("politicalOrReligious", receipt.political_or_religious),
        ("antisocialOrHate", receipt.antisocial_or_hate),
    ];
    for (field, declared) in checks {
        let attested = rights
            .pointer(&format!("/content/{field}"))
            .and_then(Value::as_str);
        match attested {
            Some("absent") => {}
            Some("present") if declared == "allow" => {}
            _ => return false,
        }
    }
    if receipt.credit == "unknown" {
        return false;
    }
    if receipt.credit == "required" {
        let embedded_credit = !receipt.authors.is_empty()
            && (receipt.license_identifier.is_some() || receipt.license_url.is_some());
        let Some(expected_attr) = bounded_attribution(receipt) else {
            return false;
        };
        let confirmed = rights
            .pointer("/attribution/exactTexts")
            .and_then(Value::as_array)
            .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(expected_attr.as_str())));
        if !embedded_credit || !confirmed {
            return false;
        }
    }
    true
}

pub fn work_vrm_cut_bundled_digest(id: &str) -> Option<&'static str> {
    Some(match id {
        "alicia" => "237bb02efadf8c13a114af91dd8e860173081457dee87017e51011c448d05dc2",
        "anna" => "8694d2a0c09014524d5bc7fdf870f55b6efb8dbd5b399d91bde353b779502779",
        "astronaut" => "1cb8218610deafc0fd4608507fc52cf3303de84b0f641b9a452efb5e8a0e6f23",
        "avocado" => "4f8a44907bb2232178514f230aedfc4d344600287e236724a0b660420f2d995e",
        "bad-bot" => "f3af4ebdcf83c2980c4397ee7511edb7e646d0ea5abaac32c12a63fa8d5adb80",
        "bao-samurai" => "7a0ed74aedd060d11f7856d0e7838238b7cc3a58efdebb24c0de26d2407d4ee6",
        "bloody" => "c421a4e33ecbaedb29c5059a67eadfabccef7b95e814d8ad56d225a333bb6c3d",
        "blue-pixie" => "fb93f935c9b9e083bfc3b61574c79b5c4f223dc60992703584da4a89711ae3bb",
        "bot-bunny" => "1acdeaf69446bd3c565b09afef6d847e833e64ef296f5eb26f8289be91100c5a",
        "chill-palm" => "608b8a086a00f4210f1fb6802eb7f88e4050100c779134ee1acbfe495bc29f0b",
        "chill-penguin" => "52b235d5a36c17798f6ce145d1d56965a17b3be81c143d0b301e7ae881660b14",
        "clown" => "b90b76548f50fcac3512e1da153e311281434f720d5642f937a5703b59bb150d",
        "cool-alien" => "4ef6749ac4dcf3fa6d7c35f676774bf2f79c1876b8db3a42fc68f2bb01d96acf",
        "cool-pirate" => "2193b911fe1e1bf3c38b0efb3d09d173aa1c69a1092b73ef4ee1b1e6c29119ea",
        "cool-pizza" => "03b8e03afca704acb7aea825f36e4e791446e3a0596f25c79f8164beb9efd06d",
        "cool-ramen" => "376d268dacf34c575c32938ed99a055957b5674c236b2c595b85ea9066480569",
        "cool-taco" => "3beecadf0d2dd291e14cc644ade61c9151bae3e925c0acd024d5d1d1e356dd01",
        "cool-tiger" => "4b471b59517733b2f3804acc80e8ea485260efb956a5c950221e4e1ff30860e2",
        "cool-turtle" => "c6d27e78b5753044e51d2cae9df528a2e702a97f2659cbfa1986d61f9bd4e2bd",
        "coolbanana" => "4d316549404d52bb0f4f60ae91a6c7bd234e001987840df04e1e73379941aa4c",
        "cosmic-bot" => "df440a6c2222007545841a6cee74bc2c1fd253af989a4ffa895524a1c7ebe03a",
        "cosmic-dweller" => "bc3ad91852dbf3c2db76b9a65f01ca41a887c5c33df3ce7ff802f7c16819ece4",
        "crowley" => "40f6e8f4918146c1122ac58b55bb35b19f7bcc39826aeba9fce3101e72ba6973",
        "cryptovoxel" => "c5b3ae99adb04138f757b26e836c9e7d763377e7dd7b0c646c2515e818e0cad3",
        "cute-saurus" => "12a9daf0de22d4f1a70023163237a1a2bd0fb7a94d74b43b3e9d9e3295835591",
        "cyberpal" => "2c6b9f8f417e2cfe9770cdd279bfadaca34fd54f68de39192aca86bbfd886c30",
        "devil" => "2e428dd1846504a77f3936259f489a899cc92aa6179b769a1aee230f875a9b4d",
        "dino-kid" => "ec7770601b1e060e5710e5e7bfb3c597d395fffc90e3c60ef32fcd60f85afc48",
        "dracula" => "4e6442065696c1058b99a54b1ddda3457126492e69a8a92e8cd9f92d0bea165c",
        "eggplant" => "d19c5a40c4cce814878f5bd08b20781662ab13a809fa699c98ed435dbb706919",
        "erika" => "ac2030d23c791065e5cd596e251257269bc55b8c76b29a6ebf183bcfe8c7c1f7",
        "eugenia" => "e4fd8e51fcab34803aa97c509f51ed203bb1393abf7f71ab679a2d69cc512765",
        "eye-wizard" => "c64c91ecbe86b7be41d54f1765306a23bc5786032af756a917a37511c66ddc9a",
        "froggy" => "f3d2f2810868618e28e44de10d513b4a4a4f0045a52b47114ad01e068055f159",
        "fumi" => "55c936af29b1b533276a89fe327783eb377be637512302f2375e4c3442ac3418",
        "good-knight" => "29a1f88ce82c4f1fb7acf1c40bf74a00423d0e8227e41f257e6a3d01b749f713",
        "ice-cream" => "d8bc8601147df5628d0c200ea7450417fdf851e4c42716b3a43a856ce7f13b07",
        "jennifer" => "59d7d7e79d4ad24d097dfade6ca067dd99ecc885ec5545b4d61aeda357505a92",
        "jimmy" => "312131992e561cb37be8d816520715ab997ceb2aa2b43de9feb5523409db22be",
        "kage" => "dd2904a46c019e614e17561145a389587e32e475b199246e8bb62bffc81de93b",
        "kate" => "d857bca56a26730b4f78872ffa322d11b6f427580e3224d1b1cd43368b50f9de",
        "kiba" => "0d1169442836b3a348f8d9c17672bec1d7501d92b83e040ca1d0c5eb3cee225c",
        "lady-fawn" => "5cf6109a83ea89e071639979b5763e2cdf83ef683e58ce47a6763f8708996b57",
        "lady-koi" => "fb680d4f3eb5dafe7773ce6eb8117ac7c4fef67c52117b8766f8ea21ff40d236",
        "lalo-bot" => "a0494f75257134f50ee64dbed0f70a07870f275928040d267b278db32dfd79ea",
        "lil-ram" => "ecc8993f08c4814efd9d49b02d50b12f824a71cfe2d2a549f78f7bd716d6aa42",
        "mega-angel" => "1fb026140bb6539a79c78557058b46cfcc1f532d3b54ce33d64257156e8e95da",
        "megan-the-fox" => "7167d50eb9fae3d3e0453ab6ab2e26b777452b5e0dc41108dfa162a3a061efd2",
        "moon-girl" => "4f37152f0f419aac10f50affe65fd4add03747dbf0f4b3fb00d63716a586b360",
        "mummy" => "0af3d581fbf1c1493dc7528e8b593d0a19d6b637dee64c496cecfd0533618211",
        "mushroom-fairy" => "d0e95d4462b8f36452bbd60371b78a4944b56f6d964c9b49e1c750e19ea79893",
        "nightmare" => "4a03be6e76814eeeaf8e901d91ad03d6415297701c2b209ec8747e2a9d10ba52",
        "old-moustache" => "2c04e1567bfe0e864e38bbfcb09056c276e74d5540c4ea71d5e4bb0a5e74b35e",
        "olivia" => "d2597a8e0f6fbfc6c1e77886b737cea9cd9d2640474dc5cb5eafc847376a2473",
        "orion" => "32712a4aad9e83c0b2f86840ce54f1235fb9d133c5a6e7d6c5b653badc62fbb7",
        "pirate-bot" => "5e58d13c0ceaa3421c95fb5858e2d43a3748e7a695051168bfed965e1f72c2c3",
        "polybot" => "e255bace0d7de8b5fc90756efc83e167080e6db97692f23623fec5f1c67c423d",
        "polydancer" => "9bc28f2f2ab9d20aaa0da6c7b272a3f2363058414362bbfc176713c4585e4244",
        "pumpkin" => "926f0107c78a475501b8919fceb29a8ac7f8de830691bc1f6f7b304fc82727f1",
        "pyre-sorcerer" => "77a4d9ab15556b009bb1b8976e24e8aac31ec7539f4993ee2e2f97d958fd6293",
        "quaternius-female-peasant" => "00dae03b6659c4e3f080d1cd2228638671969c1397edc57a66b1861d9c6cf42a",
        "quaternius-female-ranger" => "be446f72e1d3718763f215de84b1509e0cbc1df4792772ebfcb843f22124f672",
        "quaternius-male-peasant" => "247515930bf95032103b55c78a4854a359b312f86318e84eacedcb2a44ffac00",
        "quaternius-male-ranger" => "dd59058d1cda298d78f8d9c17672bec1d7501d92b83e040ca1d0c5eb3cee225c",
        "quaternius-modular-female-adventurer" => "8d0c9852c219e023d5a8921d89df38665f41299f3b6cb9b360575a16901c91d2",
        "quaternius-modular-female-casual" => "8153d87686e2b863f709de9e9ee1316f1d1cf082f629630c57ed9b06711b41a7",
        "quaternius-modular-female-formal" => "d27837fe87d7907548e55ec6024b32d095c45c1686a3dbae6db6ff80ba1d14e4",
        "quaternius-modular-female-medieval" => "c3dd297ad74a7af8e1a8283e4cd7f0ef7288b747de08e3abeea0ea8ac7ad8f58",
        "quaternius-modular-female-punk" => "63657e5bee3ed9e836cfe64e65a9137248c4a0ef409104c7af6c8647fb3e2578",
        "quaternius-modular-female-scifi" => "6ccf6deefc1c5127da7d9648e5a26d1f82391686aebb8fb22fc732fbcf9a4bdd",
        "quaternius-modular-female-soldier" => "6a4679deb21fb429900e26460846cc9c4cdc0debc8beabd4c4b8f7fcda5508b6",
        "quaternius-modular-female-suit" => "037c8ec7e0ba80a6fed4dd3502dd5b64a7812f63b066acc725c4a4d307663d31",
        "quaternius-modular-female-witch" => "2ab292da54f3ca0fe2576d96b445e0dcad4cf630af75720b08d39f389af2be72",
        "quaternius-modular-female-worker" => "86d5e253ee54c6e9bd2b74a96f2ccd6eb652c6a5f4e97afdbab71ffe6ab2b478",
        "quaternius-modular-male-adventurer" => "2f4d7ecc2d8e76f15ffaee016b92a7b0153971eea62f01bad4732ab3ecdb7e80",
        "quaternius-modular-male-beach" => "49a15e78de542000c00e56c9629e00538581895d571d53414ee0cbf2ac156e6d",
        "quaternius-modular-male-casual" => "890d6e6d539683f5181caba8f5916df25fb0dde63622576015a24a27c2f69d3c",
        "quaternius-modular-male-casual2" => "2d11a67e58a67f95ef435880fcdc487737cd984fd8959126d2f9b02bdb5f8b7f",
        "quaternius-modular-male-farmer" => "ae5e2562fd56a5b9b68d907a3f3f1ba7cd501c863f6732c592ffe62d21236f11",
        "quaternius-modular-male-king" => "39b1d86c14f7bb263031f72e7817db86344c207e1c97d16d2e7562b8e32ee2cc",
        "quaternius-modular-male-punk" => "62ef023b0735540d1002836ab42b37f317ca981678f1f78cf436dafd2da38e2e",
        "quaternius-modular-male-spacesuit" => "f8419afaef306ba58c49142fe851b83932e0221b934c9b332b3c40161c0eeafc",
        "quaternius-modular-male-suit" => "2708f41db4bee8c51565566219966e045f4a67f69616eedd02b1c5b2547f83d8",
        "quaternius-modular-male-swat" => "c3a3a148118c8d838cea784f07884b930f1648146514d33904ff6f8c0813defb",
        "quaternius-modular-male-worker" => "7fe01fffae4295a4e22c8ac4a01147a2c1aa6551b558131ff2411b985523f7cf",
        "rabbit" => "ea5453d2d74a9bd23a1fb27159e40e8a0d402f3d42a538b28118c1639bc9eae9",
        "robert" => "5e3edaf330577ee4c3f6440b8989af3722e7c800bb90eb037f1c05cdfe61fd7c",
        "rose" => "8e44e5638ffdf935e5d6fa990aa6cba428269f342f2db024c2961ee286a41e5f",
        "rubin" => "a6cdd81f10fa710303903851b7cf94aea6694fc0f2d63bc695e9df9673b22fed",
        "sample-vrm" => "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2",
        "seedsan" => "d24a5473a53f5ab76228da7c49a3f6fc2e1a0561566123859311df1e40b26490",
        "shark-person" => "0b6931d30e5cb6615225f65531256039f43259d37a7067efb110d36a3e20760e",
        "shino" => "ef8f05c5e0c718a07ad6f455b3f302cd4d76c4e526aec68ae362a3c3569d1832",
        "shion" => "d5f5b72236b5e3225d452c2bdb6d3b63f09263fb377400f18fa451b2091fe82d",
        "skull" => "9aafbe79901873e822f68f9c9f4b004964dbdae05b275584e10649ac8b5ef4ca",
        "sport-mecha" => "c53c38a6ccb305281e1b3e820d8b5c69baa69a2c7dd0b726d87c4c6992a9fe39",
        "stitch-witch" => "bfd40328e2776c92da0e087cee8ce7abeb3da8a71c9a235f3b82d2a15210b393",
        "strawberry-princess" => "300031ba101845988e877141696162421c53b39f4e55caebee9cdc0f01113cc9",
        "teddy" => "68e0f644a8d6d250b741337b25dff188ed45a425b9658d6f42106931157e9bc8",
        "ts-vrm-hero-v1-academy-female" => "da7db2e857d85c1891728cc7743d23a03eafab80581ada0cba15ee9427085c15",
        "ts-vrm-hero-v1-academy-female-blazer" => "733b0cf6c28f95ba5763b605ee1acbf37e2450c07bdaf5c6833630b79859a7e3",
        "ts-vrm-hero-v1-academy-male" => "951576dd3911fbcb008ecbcd161b903dd2fd993df8bfd12e8ed61a93687bdcbe",
        "ts-vrm-hero-v1-action-hunter" => "465d6f0db7e5df98faef868c4cad390d46ce2fc27aac55c30ad231e0c4c69dc3",
        "ts-vrm-hero-v1-chibi-mascot" => "c5dca262b8e638ae685178904032ff06c935152be3a7629eb47137c7b8d9dee9",
        "ts-vrm-hero-v1-rofan-duke" => "23d60b6daeed3db5e980592295f3a7de024fc36868e2e5989e1e7e4cf5249f07",
        "ts-vrm-hero-v1-rofan-empress" => "9b02a08a7323dadd901eba7f348a3a5b3703c7169450be6e75b717ca7bad44d4",
        "ts-vrm-hero-v1-romance-female" => "5d6279f2748b8b23f69989023a603908ffc61b6563dc5b225fa4459044d85e5c",
        "ts-vrm-hero-v1-romance-male" => "da0fda1a3eda886e85cb1e3ef9c4911f36b1e15cbe3242bbd8e6425ea0cb83b7",
        "unicorn-person" => "bd82c6bf345ff829b4ddafe49ac750f1eee3d5b92f36cd4b5b84097610c97a77",
        "vita" => "77d4494fac38d1e8177746a28b8c5951b92742341c689de0844de96b3e56748d",
        "vivi" => "17b5c9dc2a5c8f0ce68e2e6f220688c4b2a6842a45b9a9917875e5923cc9cb56",
        "weird-cat" => "11c692c35aebc67bb39ce375f52ad6a1c9de195a01d842375d44fa0d9b79c607",
        "witch" => "33fa9a9c4c10d0ba0ab22a051809afddb9b53e7f51cbb69df91e1bf9e1653652",
        "wizzir" => "30da69949258cae5885cfe7f739cd4a5903a874ae7d615996c13489ce19c298e",
        "wolfman" => "b63f699f36d5db203a6029add68982148f4c3868f2ed1c9df0d404b5123a3d40",
        "yeti-dude" => "c61d055ba807e88876a0805e0130f1b742310c116870af610ceba032284ebba5",
        "zombie" => "4d17e44cd4d1e11f860aedc5952ef16266ab6775d69a8cbe096f7d423d8cbb58",
        _ => return None,
    })
}
