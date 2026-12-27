use super::*;
use crate::{
    crypto::{base64_encode, base64url_decode, format_iso8601_utc, random_uuid_v4, sha256_hex},
    outbound_http::OutboundRequest,
};
use std::{
    io::{Read, Write},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use url::Url;
const VERSION: &str = "toonspectrum.supabase-object-storage.v1";
const CACHE: &str = "max-age=31536000, immutable";
#[derive(Clone)]
pub struct Storage {
    origin: String,
    key: String,
    bucket: String,
    timeout: u64,
    max_asset: u64,
    max_metadata: u64,
    max_response: usize,
}

impl std::fmt::Debug for Storage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Storage")
            .field("bucket", &self.bucket)
            .finish_non_exhaustive()
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Asset {
    pub id: String,
    name: String,
    width: u32,
    height: u32,
    created: u64,
    digest: String,
    bytes: usize,
}

impl Asset {
    pub fn valid(&self) -> bool {
        self.digest.len() == 64
            && self.digest.bytes().all(|b| b.is_ascii_hexdigit())
            && (1..=256).contains(&self.width)
            && (1..=256).contains(&self.height)
            && self.bytes > 0
            && identifier(&json!(self.id))
    }
    pub fn summary(&self) -> Value {
        json!({"id":self.id,"name":self.name,"width":self.width,"height":self.height,"createdAt":format_iso8601_utc(self.created)})
    }

    fn path(&self) -> String {
        format!("sha256/{}/{}", &self.digest[..2], self.digest)
    }
}

pub(super) fn unavailable() -> ApiError {
    ApiError::new(
        503,
        json!({"statusCode":503,"error":"Service Unavailable","message":"가구 저장소가 구성되지 않았어요."}),
    )
}

fn failed() -> ApiError {
    database_unavailable_503("furniture.storage")
}

impl Storage {
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Option<Self> {
        let env = |k: &str| get(&format!("SUPABASE_OBJECT_STORAGE_{k}"));
        if env("ENABLED")? != "true" {
            return None;
        }
        let url = Url::parse(&env("URL")?).ok()?;
        let key = env("SECRET_KEY").or_else(|| env("SERVICE_ROLE_KEY"))?;
        if url.scheme() != "https"
            || url.path() != "/"
            || url.query().is_some()
            || url.fragment().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
            || !(32..=16384).contains(&key.len())
            || key.chars().any(char::is_whitespace)
            || key.starts_with("sb_publishable_")
        {
            return None;
        }
        let bucket = env("SOURCE_BUCKET")?;
        let derived = env("DERIVED_BUCKET")?;
        let export = env("EXPORT_BUCKET")?;
        if bucket == derived
            || bucket == export
            || export == derived
            || [&bucket, &derived, &export].iter().any(|s| {
                !(3..=63).contains(&s.len()) || !identifier(&json!(s)) || s.ends_with(['-', '_'])
            })
        {
            return None;
        }
        let bound = |name, default, min, max| {
            let n = match env(name) {
                Some(v) => v.parse::<u64>().ok()?,
                None => default,
            };
            (min..=max).contains(&n).then_some(n)
        };
        Some(Self {
            origin: url.origin().ascii_serialization(),
            key,
            bucket,
            timeout: bound("TIMEOUT_MS", 15000, 100, 120000)?,
            max_asset: bound("MAXIMUM_ASSET_BYTES", 64 << 20, 1, 5 << 30)?,
            max_metadata: bound("MAXIMUM_CONTROL_METADATA_BYTES", 4096, 512, 16384)?,
            max_response: bound("MAXIMUM_RESPONSE_BYTES", 65536, 1024, 262144)? as usize,
        })
    }

    fn request(
        &self,
        state: &CoreState,
        path: &str,
        mut headers: Vec<(String, String)>,
        body: Option<Vec<u8>>,
    ) -> Result<Option<Value>, ApiError> {
        headers.push(("apikey".into(), self.key.clone()));
        headers.push(("Accept".into(), "application/json".into()));
        if !self.key.starts_with("sb_secret_") {
            headers.push(("Authorization".into(), format!("Bearer {}", self.key)))
        }
        let res = state
            .outbound
            .execute(&OutboundRequest {
                url: format!("{}/storage/v1{path}", self.origin),
                method: if body.is_some() { "POST" } else { "GET" }.into(),
                body: body.map(Into::into),
                headers,
                timeout_ms: self.timeout,
                max_response_bytes: self.max_response,
            })
            .map_err(|_| failed())?;
        if !(200..300).contains(&res.status) {
            return Ok(None);
        }
        serde_json::from_slice(&res.body)
            .map(Some)
            .map_err(|_| failed())
    }
    pub(super) fn upload(&self, state: &CoreState, b: Value) -> Result<Asset, ApiError> {
        let (name, png, width, height) = image(b)?;
        let asset = Asset {
            id: random_uuid_v4(),
            digest: sha256_hex(&png),
            bytes: png.len(),
            width,
            height,
            name,
            created: unix_timestamp_ms(),
        };
        let opaque = |s: &str| format!("{s}:{}", sha256_hex(asset.id.as_bytes()));
        let digest = format!("sha256:{}", asset.digest);
        let meta = json!({
            "contractVersion": VERSION, "purpose": "source", "digest": digest,
            "byteLength": asset.bytes,
            "control": {
                "documentId": opaque("furniture"),
                "operationId": opaque("furniture-upload"),
                "labels": {"purpose": "source", "reference": opaque("ref")}
            }
        })
        .to_string();
        if png.len() as u64 > self.max_asset || meta.len() as u64 > self.max_metadata {
            return Err(failed());
        }
        let key = format!("{}/{}", self.bucket, asset.path());
        let headers = vec![
            ("Content-Type".into(), "image/png".into()),
            ("Cache-Control".into(), CACHE.into()),
            ("x-upsert".into(), "false".into()),
            ("x-metadata".into(), base64_encode(meta.as_bytes())),
        ];
        if let Some(reply) = self.request(state, &format!("/object/{key}"), headers, Some(png))? {
            if reply["Key"] != key {
                return Err(failed());
            }
        } else {
            // 레지스트리 커밋 실패 후 재시도라면 동일한 불변 객체만 재사용한다.
            let info = self
                .request(
                    state,
                    &format!("/object/info/authenticated/{key}"),
                    vec![],
                    None,
                )?
                .ok_or_else(failed)?;
            let m = &info["metadata"];
            if info["name"] != asset.path()
                || info["bucket_id"] != self.bucket
                || info["size"] != asset.bytes
                || info["content_type"] != "image/png"
                || info["cache_control"] != CACHE
                || m["contractVersion"] != VERSION
                || m["purpose"] != "source"
                || m["digest"] != digest
                || m["byteLength"] != asset.bytes
            {
                return Err(failed());
            }
        }
        Ok(asset)
    }
    pub(super) fn sign(&self, state: &CoreState, asset: &Asset) -> Result<Value, ApiError> {
        let path = format!("/object/sign/{}/{}", self.bucket, asset.path());
        let reply = self
            .request(
                state,
                &path,
                vec![("Content-Type".into(), "application/json".into())],
                Some(br#"{"expiresIn":900}"#.to_vec()),
            )?
            .ok_or_else(failed)?;
        let signed = reply["signedURL"]
            .as_str()
            .filter(|s| s.starts_with(&format!("{path}?")))
            .ok_or_else(failed)?;
        let url =
            Url::parse(&format!("{}/storage/v1{signed}", self.origin)).map_err(|_| failed())?;
        let mut pairs = url.query_pairs();
        if url.fragment().is_some()
            || url.path() != format!("/storage/v1{path}")
            || !pairs
                .next()
                .is_some_and(|(k, v)| k == "token" && (16..=16384).contains(&v.len()))
            || pairs.next().is_some()
        {
            return Err(failed());
        }
        Ok(json!({"url":url.as_str(),"expiresInSeconds":900}))
    }
}

fn dimensions(b: &[u8]) -> Option<(&'static str, u32, u32)> {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") && b.len() >= 24 {
        return Some((
            "png",
            u32::from_be_bytes(b[16..20].try_into().ok()?),
            u32::from_be_bytes(b[20..24].try_into().ok()?),
        ));
    }
    if b.len() < 30 || !b.starts_with(b"RIFF") || &b[8..12] != b"WEBP" {
        return None;
    }
    let le = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], 0]);
    let (w, h) = match &b[12..16] {
        b"VP8X" => (le(24) + 1, le(27) + 1),
        b"VP8 " => (
            le(26) & 16383,
            u32::from(u16::from_le_bytes([b[28], b[29]])) & 16383,
        ),
        b"VP8L" => {
            let v = u32::from_le_bytes(b[21..25].try_into().ok()?);
            ((v & 16383) + 1, ((v >> 14) & 16383) + 1)
        }
        _ => return None,
    };
    Some(("webp", w, h))
}

pub(super) fn image(b: Value) -> Result<(String, Vec<u8>, u32, u32), ApiError> {
    let bad = ApiError::bad_request;
    let raw = b["dataBase64"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| bad("업로드할 이미지를 확인해 주세요."))?;
    if !matches!(b["declaredMime"].as_str(), Some("image/png" | "image/webp")) {
        return Err(bad("PNG 또는 WebP만 올릴 수 있어요."));
    }
    let name = b["name"]
        .as_str()
        .unwrap_or_default()
        .replace(char::is_control, " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(40)
        .collect::<String>();
    if name.is_empty() {
        return Err(bad("가구 이름을 확인해 주세요."));
    }
    let encoded = raw
        .replace(char::is_whitespace, "")
        .replace('+', "-")
        .replace('/', "_");
    if encoded.len() > 1_048_576_usize.div_ceil(3) * 4 {
        return Err(bad("가구 이미지는 1MB 이하로 올려 주세요."));
    }
    let bytes = base64url_decode(encoded.trim_end_matches('='))
        .filter(|v| !v.is_empty())
        .ok_or_else(|| bad("업로드한 파일을 읽지 못했어요."))?;
    if bytes.len() > 1048576 {
        return Err(bad("가구 이미지는 1MB 이하로 올려 주세요."));
    }
    let (codec, w, h) =
        dimensions(&bytes).ok_or_else(|| bad("이 파일은 지원하지 않는 이미지 형식이에요."))?;
    if b["declaredMime"] != format!("image/{codec}") {
        return Err(bad("선택한 형식과 실제 파일 내용이 달라요."));
    }
    if w == 0 || h == 0 {
        return Err(bad("이미지 크기를 읽지 못했어요."));
    }
    if w.max(h) > 1024 {
        return Err(bad("가구는 한 변이 1024픽셀 이하여야 해요."));
    }
    let longest = w.max(h).max(256);
    let scale = |n: u32| ((n * 256 + longest / 2) / longest).max(1);
    let (w, h) = (scale(w), scale(h));
    let png = reencode(codec, bytes, w, h)?;
    if dimensions(&png) != Some(("png", w, h)) {
        return Err(bad("가구를 변환하지 못했어요."));
    }
    Ok((name, png, w, h))
}
// 셸·파일 경로·자동 포맷 탐지·환경 비밀·네트워크 프로토콜은 전달하지 않는다.
// RGBA 한 프레임만 허용하고 두 파이프를 동시에 비우며 시간 초과 시 프로세스를 회수한다.
fn reencode(codec: &str, bytes: Vec<u8>, w: u32, h: u32) -> Result<Vec<u8>, ApiError> {
    let mut child = Command::new("ffmpeg")
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .args([
            "-nostdin",
            "-v",
            "error",
            "-protocol_whitelist",
            "pipe",
            "-f",
            "image2pipe",
            "-threads",
            "1",
            "-max_pixels",
            "1048576",
            "-c:v",
            codec,
            "-i",
            "pipe:0",
            "-frames:v",
            "1",
            "-map_metadata",
            "-1",
            "-vf",
            &format!("scale={w}:{h},format=rgba"),
            "-threads",
            "1",
            "-c:v",
            "png",
            "-f",
            "image2pipe",
            "pipe:1",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| failed())?;
    let mut input = child.stdin.take().ok_or_else(failed)?;
    let output = child.stdout.take().ok_or_else(failed)?;
    thread::scope(|scope| {
        let writer = scope.spawn(move || input.write_all(&bytes));
        let reader = scope.spawn(move || {
            let mut out = Vec::new();
            output.take(524289).read_to_end(&mut out).map(|_| out)
        });
        let start = Instant::now();
        let success = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status.success(),
                Ok(None) if start.elapsed() < Duration::from_secs(5) => {
                    thread::sleep(Duration::from_millis(10))
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break false;
                }
            }
        };
        let written = writer.join().map_err(|_| failed())?;
        let png = reader.join().map_err(|_| failed())?.map_err(|_| failed())?;
        if !success || written.is_err() || png.len() > 524288 {
            return Err(ApiError::bad_request("이미지를 읽지 못했어요."));
        }
        Ok(png)
    })
}
