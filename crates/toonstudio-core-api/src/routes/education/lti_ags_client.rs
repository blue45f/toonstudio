#![forbid(unsafe_code)]
//! 교육 LTI 1.3 딥 링킹 응답 JWT 조립 및 AGS OAuth2 토큰 교환·lineitem 조회·점수 전송 클라이언트.

use bytes::Bytes;
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};

use super::lti_launch_and_ags::{
    sign_lti_tool_jwt, LtiLaunchError, LtiToolKey, FETCH_TIMEOUT_MS, LTI_DEPLOYMENT_ID_CLAIM,
    LTI_MESSAGE_TYPE_CLAIM, LTI_VERSION, LTI_VERSION_CLAIM, MAX_RESPONSE_BYTES,
};
use super::lti_state_and_policy::{
    is_public_https_url, json_clean_number, LtiDeepLinkContentItem,
};
use super::policy::encode_form_urlencoded;

const LTI_DEEP_LINKING_DATA_CLAIM: &str = "https://purl.imsglobal.org/spec/lti-dl/claim/data";
const LTI_DEEP_LINKING_CONTENT_ITEMS_CLAIM: &str =
    "https://purl.imsglobal.org/spec/lti-dl/claim/content_items";
const LTI_DEEP_LINKING_RESPONSE_TYPE: &str = "LtiDeepLinkingResponse";
pub(super) const AGS_SCORE_SCOPE: &str = "https://purl.imsglobal.org/spec/lti-ags/scope/score";

/// 딥 링킹 응답 JWT payload를 만든다.
pub(super) fn build_deep_linking_response_payload(
    issuer: &str,
    audience: &str,
    deployment_id: &str,
    data: Option<&str>,
    content_items: &[LtiDeepLinkContentItem],
    now_ms: u64,
) -> Map<String, Value> {
    let now_secs = now_ms / 1_000;
    let items: Vec<Value> = content_items
        .iter()
        .map(|item| {
            json!({
                "type": "ltiResourceLink",
                "title": item.title,
                "url": item.url,
            })
        })
        .collect();
    let mut map = Map::new();
    map.insert("iss".into(), json!(issuer));
    map.insert("aud".into(), json!(audience));
    map.insert("iat".into(), json!(now_secs));
    map.insert("exp".into(), json!(now_secs + 300));
    map.insert("nonce".into(), json!(random_uuid_v4()));
    map.insert(LTI_VERSION_CLAIM.into(), json!(LTI_VERSION));
    map.insert(
        LTI_MESSAGE_TYPE_CLAIM.into(),
        json!(LTI_DEEP_LINKING_RESPONSE_TYPE),
    );
    map.insert(LTI_DEPLOYMENT_ID_CLAIM.into(), json!(deployment_id));
    if let Some(d) = data.filter(|s| !s.is_empty()) {
        map.insert(LTI_DEEP_LINKING_DATA_CLAIM.into(), json!(d));
    }
    map.insert(LTI_DEEP_LINKING_CONTENT_ITEMS_CLAIM.into(), json!(items));
    map
}

/// AGS OAuth2 `client_credentials`(`jwt-bearer`) 접근 토큰을 요청한다.
pub(super) fn request_ags_access_token(
    outbound: &dyn OutboundHttpClient,
    token_endpoint: &str,
    client_id: &str,
    tool_key: &LtiToolKey,
    scope: &str,
    now_ms: u64,
) -> Result<String, LtiLaunchError> {
    if !is_public_https_url(token_endpoint) {
        return Err(LtiLaunchError::new(
            "invalid_platform",
            "LMS 토큰 주소가 올바르지 않아요.",
        ));
    }
    let mut assertion_claims = Map::new();
    assertion_claims.insert("iss".into(), json!(client_id));
    assertion_claims.insert("sub".into(), json!(client_id));
    assertion_claims.insert("aud".into(), json!(token_endpoint));
    assertion_claims.insert("jti".into(), json!(random_uuid_v4()));
    let assertion = sign_lti_tool_jwt(tool_key, assertion_claims, now_ms)?;
    let form_body = encode_form_urlencoded(&[
        ("grant_type", "client_credentials".to_string()),
        (
            "client_assertion_type",
            "urn:ietf:params:oauth:client-assertion-type:jwt-bearer".to_string(),
        ),
        ("client_assertion", assertion),
        ("scope", scope.to_string()),
    ]);
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: token_endpoint.to_string(),
            headers: vec![
                (
                    "Content-Type".into(),
                    "application/x-www-form-urlencoded".into(),
                ),
                ("Accept".into(), "application/json".into()),
            ],
            body: Some(Bytes::from(form_body)),
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_RESPONSE_BYTES,
        })
        .map_err(|_| {
            LtiLaunchError::new("provider_unreachable", "LMS 플랫폼에 연결하지 못했어요.")
        })?;
    if !(200..300).contains(&res.status) {
        return Err(LtiLaunchError::new(
            "ags_token_failed",
            "LMS 성적 전송 권한을 받지 못했어요.",
        ));
    }
    let payload: Value = serde_json::from_slice(&res.body).map_err(|_| {
        LtiLaunchError::new(
            "ags_token_failed",
            "LMS 플랫폼의 응답을 읽지 못했어요.",
        )
    })?;
    payload
        .as_object()
        .and_then(|m| m.get("access_token"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            LtiLaunchError::new(
                "ags_token_failed",
                "LMS 플랫폼이 성적 전송 권한을 주지 않았어요.",
            )
        })
}

/// AGS lineitem의 `scoreMaximum`을 읽는다. 실패 시 `None`(호출자가 25 폴백).
pub(super) fn get_ags_lineitem_score_maximum(
    outbound: &dyn OutboundHttpClient,
    lineitem_url: &str,
    access_token: &str,
) -> Option<f64> {
    if !is_public_https_url(lineitem_url) {
        return None;
    }
    let res = outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: lineitem_url.to_string(),
            headers: vec![
                ("Authorization".into(), format!("Bearer {access_token}")),
                (
                    "Accept".into(),
                    "application/vnd.ims.lis.v2.lineitem+json".into(),
                ),
            ],
            body: None,
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_RESPONSE_BYTES,
        })
        .ok()?;
    if !(200..300).contains(&res.status) {
        return None;
    }
    let payload: Value = serde_json::from_slice(&res.body).ok()?;
    payload
        .as_object()?
        .get("scoreMaximum")?
        .as_f64()
        .filter(|v| v.is_finite() && *v > 0.0)
}

/// AGS 점수를 정확한 `lineitem_url`로 `POST` 전송한다(`/scores` 접미사 추가 금지).
#[allow(clippy::too_many_arguments)]
pub(super) fn post_ags_score(
    outbound: &dyn OutboundHttpClient,
    lineitem_url: &str,
    access_token: &str,
    user_id: &str,
    score_given: f64,
    score_maximum: f64,
    comment: Option<&str>,
    now_ms: u64,
) -> Result<(), LtiLaunchError> {
    if !is_public_https_url(lineitem_url) {
        return Err(LtiLaunchError::new(
            "ags_post_failed",
            "LMS 성적 주소가 올바르지 않아요.",
        ));
    }
    let mut body = Map::new();
    body.insert("userId".into(), json!(user_id));
    body.insert("scoreGiven".into(), json_clean_number(score_given));
    body.insert("scoreMaximum".into(), json_clean_number(score_maximum));
    body.insert("activityProgress".into(), json!("Completed"));
    body.insert("gradingProgress".into(), json!("FullyGraded"));
    body.insert("timestamp".into(), json!(format_iso8601_utc(now_ms)));
    if let Some(c) = comment.filter(|s| !s.is_empty()) {
        body.insert("comment".into(), json!(c));
    }
    let serialized = serde_json::to_vec(&Value::Object(body)).map_err(|_| {
        LtiLaunchError::new("ags_post_failed", "LMS 성적 본문 직렬화에 실패했어요.")
    })?;
    let res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: lineitem_url.to_string(),
            headers: vec![
                ("Authorization".into(), format!("Bearer {access_token}")),
                (
                    "Content-Type".into(),
                    "application/vnd.ims.lis.v2.score+json".into(),
                ),
                ("Accept".into(), "application/json".into()),
            ],
            body: Some(Bytes::from(serialized)),
            timeout_ms: FETCH_TIMEOUT_MS,
            max_response_bytes: MAX_RESPONSE_BYTES,
        })
        .map_err(|_| {
            LtiLaunchError::new("ags_post_failed", "LMS에 점수를 보내지 못했어요.")
        })?;
    if !(200..300).contains(&res.status) {
        return Err(LtiLaunchError::new(
            "ags_post_failed",
            "LMS가 점수를 거절했어요.",
        ));
    }
    Ok(())
}
