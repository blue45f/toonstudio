//! 정적·반복 JSON 오류 응답 헬퍼 (`serde_json::json!` 매크로 AST/언와인드 팽창 제거).

use serde_json::{Map, Value};

use crate::security_middleware::ApiError;

impl ApiError {
    pub(crate) fn static_json(status: u16, body: &'static [u8]) -> Self {
        let value = serde_json::from_slice(body).unwrap_or_else(|_| Value::Object(Map::new()));
        Self::new(status, value)
    }

    pub(crate) fn error_message(status: u16, message: impl Into<String>) -> Self {
        let mut map = Map::new();
        map.insert("error".to_owned(), Value::String(message.into()));
        Self::new(status, Value::Object(map))
    }

    pub(crate) fn state_poisoned(message: &'static str) -> Self {
        Self::error_message(500, message)
    }

    pub(crate) fn code_only(status: u16, code: &'static str) -> Self {
        let mut map = Map::new();
        map.insert("code".to_owned(), Value::String(code.to_owned()));
        Self::new(status, Value::Object(map))
    }

    pub(crate) fn conflict_message(message: impl Into<String>) -> Self {
        let mut map = Map::new();
        map.insert("error".to_owned(), Value::String("Conflict".to_owned()));
        map.insert("message".to_owned(), Value::String(message.into()));
        map.insert("statusCode".to_owned(), Value::from(409_u16));
        Self::new(409, Value::Object(map))
    }

    pub(crate) fn too_many_requests(message: impl Into<String>) -> Self {
        let mut map = Map::new();
        map.insert(
            "error".to_owned(),
            Value::String("Too Many Requests".to_owned()),
        );
        map.insert("message".to_owned(), Value::String(message.into()));
        map.insert("statusCode".to_owned(), Value::from(429_u16));
        Self::new(429, Value::Object(map))
    }

    pub(crate) fn rate_limited(message: impl Into<String>) -> Self {
        let mut map = Map::new();
        map.insert("code".to_owned(), Value::String("RATE_LIMITED".to_owned()));
        map.insert(
            "error".to_owned(),
            Value::String("Too Many Requests".to_owned()),
        );
        map.insert("message".to_owned(), Value::String(message.into()));
        map.insert("statusCode".to_owned(), Value::from(429_u16));
        Self::new(429, Value::Object(map))
    }

    pub(crate) fn service_unavailable_message(message: impl Into<String>) -> Self {
        let mut map = Map::new();
        map.insert(
            "error".to_owned(),
            Value::String("Service Unavailable".to_owned()),
        );
        map.insert("message".to_owned(), Value::String(message.into()));
        map.insert("statusCode".to_owned(), Value::from(503_u16));
        Self::new(503, Value::Object(map))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::ApiError;
    use crate::http_types::{
        json_deleted, json_deleted_soft_false, json_empty_object, json_ok, json_received,
        HttpResponse, ResponseBody, JSON_ACCEPTED_TRUE_BYTES, JSON_OK_BYTES,
        JSON_UNAUTHENTICATED_BYTES,
    };

    fn response_bytes(res: HttpResponse) -> Vec<u8> {
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected bytes body");
        };
        bytes.to_vec()
    }

    #[test]
    fn static_json_responses_match_serde_json_bytes_exactly() {
        let cases = [
            (200, b"{}".as_slice(), json!({})),
            (200, JSON_OK_BYTES, json!({ "ok": true })),
            (202, JSON_ACCEPTED_TRUE_BYTES, json!({ "accepted": true })),
            (
                200,
                JSON_UNAUTHENTICATED_BYTES,
                json!({ "authenticated": false, "user": null }),
            ),
        ];
        for (status, raw, expected) in cases {
            let static_res = HttpResponse::static_json(status, raw);
            let json_res = HttpResponse::json(status, &expected);
            assert_eq!(static_res.status, json_res.status);
            assert_eq!(static_res.headers, json_res.headers);
            assert_eq!(response_bytes(static_res), response_bytes(json_res));
        }
    }

    #[test]
    fn value_helpers_match_json_macro_bytes_exactly() {
        let pairs = [
            (json_empty_object(), json!({})),
            (json_ok(), json!({ "ok": true })),
            (json_deleted(true), json!({ "deleted": true })),
            (json_deleted(false), json!({ "deleted": false })),
            (
                json_deleted_soft_false(),
                json!({ "deleted": false, "soft": false }),
            ),
            (json_received(), json!({ "received": true })),
        ];
        for (actual, expected) in pairs {
            assert_eq!(
                serde_json::to_vec(&actual).unwrap(),
                serde_json::to_vec(&expected).unwrap()
            );
        }
    }

    #[test]
    fn api_error_helpers_match_json_macro_bytes_exactly() {
        let cases = [
            (
                ApiError::state_poisoned("Creator state poisoned"),
                json!({ "error": "Creator state poisoned" }),
                500,
            ),
            (
                ApiError::error_message(503, "boom"),
                json!({ "error": "boom" }),
                503,
            ),
            (
                ApiError::code_only(502, "LEGACY_UPSTREAM_INVALID_URL"),
                json!({ "code": "LEGACY_UPSTREAM_INVALID_URL" }),
                502,
            ),
            (
                ApiError::conflict_message("중복 요청이에요."),
                json!({ "statusCode": 409, "error": "Conflict", "message": "중복 요청이에요." }),
                409,
            ),
            (
                ApiError::too_many_requests("잠시 후 다시 시도해 주세요."),
                json!({ "statusCode": 429, "error": "Too Many Requests", "message": "잠시 후 다시 시도해 주세요." }),
                429,
            ),
            (
                ApiError::rate_limited("limit"),
                json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": "limit" }),
                429,
            ),
            (
                ApiError::service_unavailable_message("offline"),
                json!({ "statusCode": 503, "error": "Service Unavailable", "message": "offline" }),
                503,
            ),
            (
                ApiError::static_json(
                    502,
                    br#"{"code":"LEGACY_UPSTREAM_UNAVAILABLE","retryable":true}"#,
                ),
                json!({ "code": "LEGACY_UPSTREAM_UNAVAILABLE", "retryable": true }),
                502,
            ),
            (
                ApiError::static_json(
                    400,
                    r#"{"code":"MOTION_INPUT_INVALID","error":"Bad Request","message":"선택한 기능의 입력 조건을 확인해 주세요.","retryable":false,"statusCode":400}"#.as_bytes(),
                ),
                json!({
                    "statusCode": 400,
                    "error": "Bad Request",
                    "code": "MOTION_INPUT_INVALID",
                    "message": "선택한 기능의 입력 조건을 확인해 주세요.",
                    "retryable": false,
                }),
                400,
            ),
        ];
        for (err, expected, status) in cases {
            assert_eq!(err.status, status);
            assert_eq!(
                serde_json::to_vec(&err.body).unwrap(),
                serde_json::to_vec(&expected).unwrap()
            );
        }
    }
}
