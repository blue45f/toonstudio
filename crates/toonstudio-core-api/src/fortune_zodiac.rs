//! 별자리 출처 응답의 로컬 결정문.
//! 단독 Rust 컷오버 모드(`LEGACY_API_UPSTREAM_URL` 미설정)에서 `routes::fortune_source`가
//! `SharedRateLimiter` 뒤에서 `POST /api/fortune/source/zodiac` 요청을 직접 처리하며,
//! 혼합 Strangler 모드에서는 NestJS 프록시를 유지한다.

use crate::crypto::{format_iso8601_utc, utc_day_key};
use crate::http_types::HttpResponse;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::OnceLock;

const CACHE_CONTROL: &str = "private, no-store, max-age=0";
const INVALID_SIGN: &str = "별자리만 선택해 주세요. 이름·생년월일은 받지 않아요.";
const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1000;
static TEMPLATES: OnceLock<BTreeMap<String, String>> = OnceLock::new();

#[derive(Debug, Serialize)]
pub struct LocalZodiacReading<'a> {
    sign: &'a str,
    text: String,
    provenance: LocalProvenance,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalProvenance {
    provider: &'static str,
    source: &'static str,
    source_date: String,
    time_zone: &'static str,
    generated_at: String,
    status: &'static str,
    external_status: &'static str,
}

/// 고정된 요청 시각으로 한국 날짜와 정본 한국어 콘티를 계산한다.
/// 외부 공급처나 작품 카탈로그는 읽지 않는다. 지원하지 않는 기호는 `None`이다.
pub fn local_reading(sign: &str, now_ms: u64) -> Option<LocalZodiacReading<'_>> {
    let templates = TEMPLATES.get_or_init(|| {
        serde_json::from_str(include_str!("fortune_zodiac_text_templates.json"))
            .expect("별자리 문구 생성 결과가 유효해야 한다")
    });
    let template = templates.get(sign)?;
    let source_date = utc_day_key(now_ms.saturating_add(KST_OFFSET_MS));
    let seed = format!("{source_date}:ara:zodiac:{sign}");
    let score = 62 + ((u64::from(first_daily_draw(&seed)) * 36) >> 32);
    Some(LocalZodiacReading {
        sign,
        text: template.replace("{score}", &score.to_string()),
        provenance: LocalProvenance {
            provider: "ToonStudio local",
            source: "local-deterministic",
            source_date,
            time_zone: "Asia/Seoul",
            generated_at: format_iso8601_utc(now_ms),
            status: "local-default",
            external_status: "disabled",
        },
    })
}

/// `POST /api/fortune/source/zodiac` 단독 컷오버 라우트(`routes::fortune_source`)와
/// 대조 테스트에서 공유하는 HTTP 응답 어댑터.
pub fn local_response(body: &[u8], now_ms: u64) -> HttpResponse {
    let input = serde_json::from_slice::<Value>(body).ok();
    let sign = input
        .as_ref()
        .and_then(Value::as_object)
        .filter(|object| object.len() == 1)
        .and_then(|object| object.get("sign"))
        .and_then(Value::as_str);
    let mut response = match sign.and_then(|sign| local_reading(sign, now_ms)) {
        Some(result) => HttpResponse::json(201, &json!(result)),
        None => HttpResponse::json(
            400,
            &json!({ "statusCode": 400, "error": "Bad Request", "message": INVALID_SIGN }),
        ),
    };
    response.set_header("Cache-Control", CACHE_CONTROL);
    response
}

/// 보안용 난수가 아니다. 기존 TS 운세 시드의 UTF-16 및 32비트 래핑을 보존한다.
fn first_daily_draw(seed: &str) -> u32 {
    let h = seed.encode_utf16().fold(2_166_136_261_u32, |value, unit| {
        (value ^ u32::from(unit)).wrapping_mul(16_777_619)
    });
    let a = h.wrapping_add(0x6d2b79f5);
    let t = (a ^ (a >> 15)).wrapping_mul(1 | a);
    let t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
    t ^ (t >> 14)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct SourceProof {
        sign: String,
        unix_ms: u64,
        generated_at: String,
        text: String,
        source_date: String,
    }

    #[test]
    fn matches_the_existing_ts_engine_across_year_and_leap_day_boundaries() {
        let rows: Vec<SourceProof> =
            serde_json::from_str(include_str!("../tests/fixtures/fortune-zodiac-port.json"))
                .expect("TS 정본 대조 자료");
        assert_eq!(rows.len(), 48);
        for row in rows {
            let response = local_reading(&row.sign, row.unix_ms).expect("지원하는 별자리");
            let actual = serde_json::to_value(response).expect("응답 직렬화");
            assert_eq!(
                actual,
                json!({
                    "sign": row.sign,
                    "text": row.text,
                    "provenance": {
                        "provider": "ToonStudio local",
                        "source": "local-deterministic",
                        "sourceDate": row.source_date,
                        "timeZone": "Asia/Seoul",
                        "generatedAt": row.generated_at,
                        "status": "local-default",
                        "externalStatus": "disabled"
                    }
                }),
                "기존 콘티 불일치: {} / {}",
                row.sign,
                row.source_date
            );
        }
    }

    #[test]
    fn preserves_the_isolated_nest_status_and_cache_contract() {
        let now = 1_735_689_600_000;
        let response = local_response(br#"{"sign":"aries"}"#, now);
        assert_eq!(response.status, 201);
        let private_cache = |response: &HttpResponse| {
            response.headers.iter().any(|(name, value)| {
                name.eq_ignore_ascii_case("cache-control") && value == CACHE_CONTROL
            })
        };
        assert!(private_cache(&response));
        for body in [
            br#"{"sign":"unknown"}"#.as_slice(),
            br#"{"sign":"aries","extra":true}"#,
            b"{}",
            b"[]",
            b"null",
        ] {
            let response = local_response(body, now);
            assert_eq!(response.status, 400);
            assert!(private_cache(&response));
        }
    }

    #[test]
    fn rejects_unknown_or_noncanonical_signs() {
        for invalid in ["", "Aries", " aries", "ophiuchus", "양자리"] {
            assert!(local_reading(invalid, 1_735_689_600_000).is_none());
        }
    }
}
