#![forbid(unsafe_code)]
//! `CaptureStorageBackend`의 S3 SigV4 서명·HTTP 송수신·검증 다운로드 보조 모듈.

use std::collections::BTreeMap;

use url::Url;

use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, sha256_hex};

pub(super) const EMPTY_SHA256: &str =
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

pub(super) fn supabase_auth_headers(key: &str) -> Vec<(String, String)> {
    let mut headers = vec![
        ("apikey".into(), key.to_string()),
        ("Accept".into(), "application/json".into()),
    ];
    if !key.starts_with("sb_secret_") {
        headers.push(("Authorization".into(), format!("Bearer {key}")));
    }
    headers
}

pub(super) fn is_lower_hex64(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn aws_encode(raw: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(raw.len());
    for &b in raw.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

fn sigv4_timestamps(now_ms: u64) -> (String, String) {
    let iso = format_iso8601_utc(now_ms);
    let date_stamp = iso[..10].replace('-', "");
    let time_stamp = iso[11..19].replace(':', "");
    (format!("{date_stamp}T{time_stamp}Z"), date_stamp)
}

fn sigv4_signature(secret: &str, date_stamp: &str, region: &str, to_sign: &str) -> String {
    let k_date = hmac_sha256(format!("AWS4{secret}").as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    hex_encode(&hmac_sha256(&k_signing, to_sign.as_bytes()))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn sigv4_headers(
    access_key: &str,
    secret_key: &str,
    region: &str,
    method: &str,
    url: &Url,
    extra: &BTreeMap<String, String>,
    payload_hash: &str,
    now_ms: u64,
) -> Vec<(String, String)> {
    let (amz_date, date_stamp) = sigv4_timestamps(now_ms);
    let host = match url.port() {
        Some(p) => format!("{}:{p}", url.host_str().unwrap_or_default()),
        None => url.host_str().unwrap_or_default().to_string(),
    };
    let mut map = BTreeMap::new();
    for (k, v) in extra {
        map.insert(k.to_ascii_lowercase(), v.trim().to_string());
    }
    map.insert("host".into(), host);
    map.insert("x-amz-content-sha256".into(), payload_hash.into());
    map.insert("x-amz-date".into(), amz_date.clone());
    let canonical_headers: String = map.iter().map(|(k, v)| format!("{k}:{v}\n")).collect();
    let signed_headers: String = map.keys().cloned().collect::<Vec<_>>().join(";");
    let canonical_uri: String = url
        .path()
        .split('/')
        .map(aws_encode)
        .collect::<Vec<_>>()
        .join("/");
    let canonical_req = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    );
    let scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        sha256_hex(canonical_req.as_bytes())
    );
    let sig = sigv4_signature(secret_key, &date_stamp, region, &to_sign);
    let auth = format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={sig}"
    );
    let mut out: Vec<(String, String)> = map.into_iter().filter(|(k, _)| k != "host").collect();
    out.push(("authorization".into(), auth));
    out
}

pub(super) fn sigv4_presigned_get(
    access_key: &str,
    secret_key: &str,
    region: &str,
    url: &Url,
    expires_secs: u64,
    now_ms: u64,
) -> String {
    let (amz_date, date_stamp) = sigv4_timestamps(now_ms);
    let scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let host = match url.port() {
        Some(p) => format!("{}:{p}", url.host_str().unwrap_or_default()),
        None => url.host_str().unwrap_or_default().to_string(),
    };
    let mut query = [
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256".to_string()),
        ("X-Amz-Credential", format!("{access_key}/{scope}")),
        ("X-Amz-Date", amz_date.clone()),
        ("X-Amz-Expires", expires_secs.to_string()),
        ("X-Amz-SignedHeaders", "host".to_string()),
    ];
    query.sort_by(|a, b| a.0.cmp(b.0));
    let canonical_query = query
        .iter()
        .map(|(k, v)| format!("{}={}", aws_encode(k), aws_encode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let canonical_uri: String = url
        .path()
        .split('/')
        .map(aws_encode)
        .collect::<Vec<_>>()
        .join("/");
    let canonical_req =
        format!("GET\n{canonical_uri}\n{canonical_query}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD");
    let to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        sha256_hex(canonical_req.as_bytes())
    );
    let sig = sigv4_signature(secret_key, &date_stamp, region, &to_sign);
    format!(
        "{}{}?{canonical_query}&X-Amz-Signature={sig}",
        url.origin().ascii_serialization(),
        url.path()
    )
}

#[cfg(test)]
mod tests {
    use super::super::CaptureStorageBackend;
    use crate::crypto::sha256_hex;

    #[test]
    fn multi_provider_routing_fails_closed_for_unconfigured_class() {
        let canonical = "source=backblaze-b2\nderived=cloudflare-r2\nexport=cloudflare-r2";
        let fp = format!("sha256:{}", sha256_hex(canonical.as_bytes()));
        let backend = CaptureStorageBackend::from_env_map(|k| match k {
            "PRIVATE_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER" => Some("backblaze-b2".into()),
            "PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT" => Some(fp.clone()),
            "R2_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED" => Some("true".into()),
            "R2_OBJECT_STORAGE_ENDPOINT" => Some("https://r2.test.example".into()),
            "R2_OBJECT_STORAGE_REGION" => Some("auto".into()),
            "R2_OBJECT_STORAGE_ACCESS_KEY_ID" => Some("r2_key_01234567".into()),
            "R2_OBJECT_STORAGE_SECRET_ACCESS_KEY" => Some("r2_secret_0123456789abcdef".into()),
            "R2_OBJECT_STORAGE_DERIVED_BUCKET" => Some("r2-derived".into()),
            "R2_OBJECT_STORAGE_SOURCE_BUCKET" => Some("r2-source-unused".into()),
            "R2_OBJECT_STORAGE_EXPORT_BUCKET" => Some("r2-export".into()),
            _ => None,
        })
        .expect("derived+export configured");
        assert_eq!(backend.provider_id_for("derived"), Some("cloudflare-r2"));
        assert_eq!(backend.provider_id_for("export"), Some("cloudflare-r2"));
        // B2 is not configured, so source must NOT silently fall back to R2!
        assert_eq!(backend.provider_id_for("source"), None);

        // When B2 IS configured for source, source routes to backblaze-b2
        let multi = CaptureStorageBackend::from_env_map(|k| match k {
            "PRIVATE_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER" => Some("backblaze-b2".into()),
            "PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER" => Some("cloudflare-r2".into()),
            "PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT" => Some(fp.clone()),
            "R2_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED" => Some("true".into()),
            "R2_OBJECT_STORAGE_ENDPOINT" => Some("https://r2.test.example".into()),
            "R2_OBJECT_STORAGE_REGION" => Some("auto".into()),
            "R2_OBJECT_STORAGE_ACCESS_KEY_ID" => Some("r2_key_01234567".into()),
            "R2_OBJECT_STORAGE_SECRET_ACCESS_KEY" => Some("r2_secret_0123456789abcdef".into()),
            "R2_OBJECT_STORAGE_DERIVED_BUCKET" => Some("r2-derived".into()),
            "R2_OBJECT_STORAGE_EXPORT_BUCKET" => Some("r2-export".into()),
            "B2_OBJECT_STORAGE_ENABLED" => Some("true".into()),
            "B2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED" => Some("true".into()),
            "B2_OBJECT_STORAGE_ENDPOINT" => Some("https://b2.test.example".into()),
            "B2_OBJECT_STORAGE_REGION" => Some("us-west-004".into()),
            "B2_OBJECT_STORAGE_ACCESS_KEY_ID" => Some("b2_key_01234567".into()),
            "B2_OBJECT_STORAGE_SECRET_ACCESS_KEY" => Some("b2_secret_0123456789abcdef".into()),
            "B2_OBJECT_STORAGE_SOURCE_BUCKET" => Some("b2-source".into()),
            _ => None,
        })
        .expect("multi-provider configured");
        assert_eq!(multi.provider_id_for("source"), Some("backblaze-b2"));
        assert_eq!(multi.provider_id_for("derived"), Some("cloudflare-r2"));
        assert_eq!(multi.provider_id_for("export"), Some("cloudflare-r2"));
    }
}
