#![forbid(unsafe_code)]
//! 구인 광장 이모트 브로드캐스트 및 스튜디오 카페 게시글·첨부 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::sse_runtime::StudioEcosystemRuntime;
use super::types::{
    EcosystemCafePostAttachment, EcosystemCafePostRecord, EcosystemPlazaEmoteRecord,
    StudioEcosystemLedger, ALLOWED_IMAGE_MIMES, MAX_CAFE_ATTACHMENT_CHARS, MAX_CAFE_IMAGES,
    MAX_CAFE_IMAGE_BYTES, MAX_CAFE_LIST_ATTACHMENT_CHARS, MAX_CAFE_POSTS, MAX_PLAZA_EMOTES,
    SCOPE_TYPES,
};
use super::{
    bounded_integer, bounded_text, enum_value, has_auth_headers, new_id, no_store_json, now_iso,
    optional_bool, optional_text, parse_json_object, require_actor, with_ledger,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn public_read_short_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !has_auth_headers(req)
    {
        res.set_header(
            "Cache-Control",
            "public, max-age=15, s-maxage=60, stale-while-revalidate=180, stale-if-error=86400",
        );
    } else {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
    }
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    res
}

pub(super) fn handle_list_plaza_emotes(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let val = with_ledger(state, ledger, true, |data| {
        let items: Vec<&EcosystemPlazaEmoteRecord> = data.plaza_emotes.iter().take(24).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(public_read_short_json(req, ctx, &val))
}

pub(super) fn handle_trigger_plaza_emote(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let shoutout = optional_text(body.get("shoutoutText"), "확성기 한줄 외침", 80)?;
    let sender_raw = optional_text(body.get("senderName"), "보낸 사람 이름", 40)?;
    let emote_id = bounded_text(body.get("emoteId"), "감정 동작 식별자", 32, true)?;
    let zone_raw = optional_text(body.get("zoneId"), "구역 식별자", 40)?;
    let record = EcosystemPlazaEmoteRecord {
        id: new_id("plaza-emote"),
        sender_id: actor,
        sender_name: if sender_raw.is_empty() {
            "광장 창작자".to_string()
        } else {
            sender_raw
        },
        emote_id,
        zone_id: (!zone_raw.is_empty()).then_some(zone_raw),
        shoutout_text: (shoutout.chars().count() >= 2).then_some(shoutout),
        created_at: now_iso(),
    };
    let val = with_ledger(state, ledger, false, |data| {
        data.plaza_emotes.insert(0, record.clone());
        if data.plaza_emotes.len() > MAX_PLAZA_EMOTES {
            data.plaza_emotes.truncate(MAX_PLAZA_EMOTES);
        }
        Ok(json!(record))
    })?;

    runtime.emit("plaza.emote_triggered", val.clone());
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_list_cafe_posts(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let clean_scope = match req.query_first("scope") {
        None => None,
        Some(raw) => Some(
            enum_value(Some(&Value::String(raw.to_string())), "카페 범위", SCOPE_TYPES)?
                .to_string(),
        ),
    };
    let val = with_ledger(state, ledger, true, |data| {
        let mut items = Vec::new();
        let mut attachment_chars = 0_usize;
        for post in data
            .cafe_posts
            .iter()
            .filter(|p| clean_scope.as_deref().is_none_or(|sc| p.scope == sc))
            .take(50)
        {
            let attachments: Vec<EcosystemCafePostAttachment> = post
                .attachments
                .iter()
                .map(|att| {
                    if attachment_chars + att.data_url.len() > MAX_CAFE_LIST_ATTACHMENT_CHARS {
                        let mut trimmed = att.clone();
                        trimmed.data_url.clear();
                        trimmed
                    } else {
                        attachment_chars += att.data_url.len();
                        att.clone()
                    }
                })
                .collect();
            let mut cloned = post.clone();
            cloned.attachments = attachments;
            items.push(cloned);
        }
        Ok(json!({ "items": items }))
    })?;
    Ok(public_read_short_json(req, ctx, &val))
}

pub(super) fn handle_create_cafe_post(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    cafe_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let cafe_id = bounded_text(
        Some(&Value::String(cafe_id_param.to_string())),
        "카페 식별자",
        128,
        true,
    )?;
    let scope = enum_value(body.get("scope"), "카페 범위", SCOPE_TYPES)?.to_string();
    let title = bounded_text(body.get("title"), "게시글 제목", 160, true)?;
    if title.chars().count() < 2 {
        return Err(ApiError::bad_request("게시글 제목은 2자 이상이어야 해요."));
    }
    let post_body = optional_text(body.get("body"), "게시글 본문", 10_000)?;
    let raw_attachments: &[Value] = match body.get("attachments") {
        None => &[],
        Some(Value::Array(arr)) => arr.as_slice(),
        Some(_) => return Err(ApiError::bad_request("첨부 이미지 정보를 확인해 주세요.")),
    };
    if raw_attachments.len() > MAX_CAFE_IMAGES {
        return Err(ApiError::bad_request(&format!(
            "이미지는 최대 {MAX_CAFE_IMAGES}장까지 첨부할 수 있어요."
        )));
    }
    if post_body.is_empty() && raw_attachments.is_empty() {
        return Err(ApiError::bad_request("본문 또는 이미지 첨부가 필요해요."));
    }

    let mut attachment_chars = 0_usize;
    let mut attachments = Vec::with_capacity(raw_attachments.len());
    for raw in raw_attachments {
        let Some(att_map) = raw.as_object() else {
            return Err(ApiError::bad_request("첨부 이미지 정보를 확인해 주세요."));
        };
        let mime_type = bounded_text(att_map.get("mimeType"), "이미지 형식", 64, true)?;
        if !ALLOWED_IMAGE_MIMES.contains(&mime_type.as_str()) {
            return Err(ApiError::bad_request(
                "PNG, JPG, WebP, GIF 이미지만 업로드할 수 있어요.",
            ));
        }
        let size_bytes =
            bounded_integer(att_map.get("sizeBytes"), "이미지 크기", 1, MAX_CAFE_IMAGE_BYTES as i64)?
                as u64;
        let expected_prefix = format!("data:{mime_type};base64,");
        let Some(data_url) = att_map.get("dataUrl").and_then(Value::as_str) else {
            return Err(ApiError::bad_request(
                "올바른 이미지 데이터 URL 형식이 아니에요.",
            ));
        };
        if !data_url.starts_with(&expected_prefix) {
            return Err(ApiError::bad_request(
                "올바른 이미지 데이터 URL 형식이 아니에요.",
            ));
        }
        attachment_chars += data_url.len();
        if attachment_chars > MAX_CAFE_ATTACHMENT_CHARS {
            return Err(ApiError::bad_request("첨부 이미지 전체 크기가 너무 커요."));
        }
        let caption_raw = optional_text(att_map.get("caption"), "이미지 설명", 200)?;
        let spoiler_blur = optional_bool(att_map.get("spoilerBlur"), "스포일러 가림 여부")?;
        let file_name = bounded_text(att_map.get("fileName"), "파일명", 200, true)?;
        attachments.push(EcosystemCafePostAttachment {
            file_name,
            mime_type,
            size_bytes,
            data_url: data_url.to_string(),
            caption: (!caption_raw.is_empty()).then_some(caption_raw),
            spoiler_blur,
        });
    }

    let channel_raw = optional_text(body.get("channel"), "채널", 64)?;
    let author_raw = optional_text(body.get("authorName"), "작성자 이름", 40)?;
    let post = EcosystemCafePostRecord {
        id: new_id("cafe-post"),
        cafe_id,
        scope,
        channel: if channel_raw.is_empty() {
            "general".to_string()
        } else {
            channel_raw
        },
        author_user_id: Some(actor.clone()),
        author_name: if author_raw.is_empty() {
            "익명 창작자".to_string()
        } else {
            author_raw
        },
        title,
        body: post_body,
        attachments,
        created_at: now_iso(),
    };

    let (response_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        data.cafe_posts.insert(0, post.clone());
        if data.cafe_posts.len() > MAX_CAFE_POSTS {
            data.cafe_posts.truncate(MAX_CAFE_POSTS);
        }
        let evt = json!({
            "postId": post.id,
            "cafeId": post.cafe_id,
            "scope": post.scope,
            "title": post.title,
            "authorUserId": actor,
        });
        Ok((json!(post), evt))
    })?;

    runtime.emit("cafe.post_created", evt_payload);
    Ok(no_store_json(201, &response_val))
}
