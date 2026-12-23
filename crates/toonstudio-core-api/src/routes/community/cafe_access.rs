#![forbid(unsafe_code)]
//! 카페 입력 검증, 멤버십·차단·권한 가드, 카페 DTO 투영 및 모더레이션 감사 로그 헬퍼.

use std::collections::HashSet;

use serde_json::{json, Map, Value};

use super::types::{
    can_manage_cafe, can_moderate_cafe, can_publish_cafe_post, CommunityCafeModerationLogRecord,
    CommunityCafeRecord, CommunityCafeRuleRecord, CommunityLedger, COMMUNITY_CAFE_JOIN_POLICIES,
    COMMUNITY_CAFE_KINDS, COMMUNITY_CAFE_POSTING_POLICIES, COMMUNITY_CAFE_VISIBILITIES,
};
use super::{clean_inline, clean_multiline, conflict_msg, slugify_cafe_name, value_as_string};
use crate::catalog_store::GENRES;
use crate::crypto::{format_iso8601_utc, hex_encode, random_bytes, random_uuid_v4};
use crate::routes::domain_users::Profiles;
use crate::security_middleware::ApiError;

const MAX_CAFE_NAME: usize = 40;
const MAX_CAFE_DESC: usize = 500;
const MAX_CAFE_TAGS: usize = 8;
const MAX_CAFE_TAG: usize = 24;
const MAX_CAFE_RULES: usize = 12;
const MAX_RULE_TITLE: usize = 60;
const MAX_RULE_DESC: usize = 300;

#[derive(Debug, Clone)]
pub(super) struct ViewerCafeState {
    pub role: Option<String>,
    pub pending_request_id: Option<String>,
    pub banned: bool,
}

#[derive(Debug, Clone)]
pub(super) struct CafeAccessScope {
    pub cafe_id: String,
    pub target_slug: String,
    pub name: String,
}

pub(super) struct CafeCreateInput {
    pub name: String,
    pub slug: Option<String>,
    pub description: String,
    pub genre: String,
    pub kind: String,
    pub tags: Vec<String>,
    pub visibility: String,
    pub join_policy: String,
    pub posting_policy: String,
    pub rules: Vec<CommunityCafeRuleRecord>,
}

#[derive(Default)]
pub(super) struct CafeUpdateInput {
    pub name: Option<String>,
    pub description: Option<String>,
    pub genre: Option<String>,
    pub kind: Option<String>,
    pub tags: Option<Vec<String>>,
    pub visibility: Option<String>,
    pub join_policy: Option<String>,
    pub posting_policy: Option<String>,
    pub rules: Option<Vec<CommunityCafeRuleRecord>>,
    pub touched_fields: Vec<&'static str>,
}

pub(super) struct ModLogInput<'a> {
    pub cafe_id: &'a str,
    pub actor_id: Option<&'a str>,
    pub action: &'a str,
    pub target_user_id: Option<&'a str>,
    pub target_post_id: Option<&'a str>,
    pub metadata: Value,
}

fn clean_cafe_tags(val: Option<&Value>) -> Vec<String> {
    let raw_items: Vec<String> = match val {
        Some(Value::Array(arr)) => arr.iter().map(|v| value_as_string(Some(v))).collect(),
        Some(Value::String(s)) => s.split([',', '\n']).map(str::to_string).collect(),
        _ => Vec::new(),
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw_items {
        let cleaned = clean_inline(&item, MAX_CAFE_TAG);
        if !cleaned.is_empty() && seen.insert(cleaned.clone()) {
            out.push(cleaned);
            if out.len() >= MAX_CAFE_TAGS {
                break;
            }
        }
    }
    out
}

fn clean_cafe_rules(val: Option<&Value>) -> Vec<CommunityCafeRuleRecord> {
    let Some(Value::Array(arr)) = val else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, item) in arr.iter().enumerate() {
        let obj = item.as_object();
        let title = clean_inline(
            &value_as_string(obj.and_then(|m| m.get("title"))),
            MAX_RULE_TITLE,
        );
        if title.is_empty() {
            continue;
        }
        let description = clean_multiline(
            &value_as_string(obj.and_then(|m| m.get("description"))),
            MAX_RULE_DESC,
        );
        out.push(CommunityCafeRuleRecord {
            id: format!("rule-{}", idx + 1),
            title,
            description,
        });
        if out.len() >= MAX_CAFE_RULES {
            break;
        }
    }
    out
}

fn parse_create_enum(
    val: Option<&Value>,
    allowed: &[&str],
    fallback: &str,
    err_msg: &str,
) -> Result<String, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(fallback.to_string()),
        Some(Value::String(s)) if s.is_empty() => Ok(fallback.to_string()),
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => Ok(s.clone()),
        _ => Err(ApiError::bad_request(err_msg)),
    }
}

pub(super) fn validate_cafe_create_input(
    body: &Map<String, Value>,
) -> Result<CafeCreateInput, ApiError> {
    let name = clean_inline(&value_as_string(body.get("name")), MAX_CAFE_NAME);
    let description = clean_multiline(&value_as_string(body.get("description")), MAX_CAFE_DESC);
    let genre = clean_inline(&value_as_string(body.get("genre")), 30);
    let custom_slug = clean_inline(&value_as_string(body.get("slug")), 60);

    if name.chars().count() < 2 {
        return Err(ApiError::bad_request("커뮤니티 이름은 2자 이상 입력해 주세요."));
    }
    if description.chars().count() < 2 {
        return Err(ApiError::bad_request("커뮤니티 소개를 2자 이상 입력해 주세요."));
    }
    if !genre.is_empty() && !GENRES.contains(&genre.as_str()) {
        return Err(ApiError::bad_request("지원하지 않는 장르예요."));
    }
    if !custom_slug.is_empty() && slugify_cafe_name(&custom_slug) != custom_slug.to_lowercase() {
        return Err(ApiError::bad_request(
            "고유 주소는 한글, 영문, 숫자와 하이픈만 사용할 수 있어요.",
        ));
    }
    let kind = parse_create_enum(
        body.get("kind"),
        &COMMUNITY_CAFE_KINDS,
        "genre",
        "지원하지 않는 커뮤니티 유형이에요.",
    )?;
    let visibility = parse_create_enum(
        body.get("visibility"),
        &COMMUNITY_CAFE_VISIBILITIES,
        "public",
        "공개 범위를 확인해 주세요.",
    )?;
    let join_policy = parse_create_enum(
        body.get("joinPolicy"),
        &COMMUNITY_CAFE_JOIN_POLICIES,
        "open",
        "가입 정책을 확인해 주세요.",
    )?;
    let posting_policy = parse_create_enum(
        body.get("postingPolicy"),
        &COMMUNITY_CAFE_POSTING_POLICIES,
        "members",
        "게시 정책을 확인해 주세요.",
    )?;

    Ok(CafeCreateInput {
        name,
        slug: (!custom_slug.is_empty()).then(|| slugify_cafe_name(&custom_slug)),
        description,
        genre,
        kind,
        tags: clean_cafe_tags(body.get("tags")),
        visibility,
        join_policy,
        posting_policy,
        rules: clean_cafe_rules(body.get("rules")),
    })
}

pub(super) fn validate_cafe_update_input(
    body: &Map<String, Value>,
) -> Result<CafeUpdateInput, ApiError> {
    let mut out = CafeUpdateInput::default();
    if let Some(v) = body.get("name") {
        let name = clean_inline(&value_as_string(Some(v)), MAX_CAFE_NAME);
        if name.chars().count() < 2 {
            return Err(ApiError::bad_request("커뮤니티 이름은 2자 이상 입력해 주세요."));
        }
        out.name = Some(name);
        out.touched_fields.push("name");
    }
    if let Some(v) = body.get("description") {
        let desc = clean_multiline(&value_as_string(Some(v)), MAX_CAFE_DESC);
        if desc.chars().count() < 2 {
            return Err(ApiError::bad_request("커뮤니티 소개를 2자 이상 입력해 주세요."));
        }
        out.description = Some(desc);
        out.touched_fields.push("description");
    }
    if let Some(v) = body.get("genre") {
        let genre = clean_inline(&value_as_string(Some(v)), 30);
        if !genre.is_empty() && !GENRES.contains(&genre.as_str()) {
            return Err(ApiError::bad_request("지원하지 않는 장르예요."));
        }
        out.genre = Some(genre);
        out.touched_fields.push("genre");
    }
    if let Some(v) = body.get("kind") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_KINDS.contains(&s) {
            return Err(ApiError::bad_request("지원하지 않는 커뮤니티 유형이에요."));
        }
        out.kind = Some(s.to_string());
        out.touched_fields.push("kind");
    }
    if let Some(v) = body.get("tags") {
        out.tags = Some(clean_cafe_tags(Some(v)));
        out.touched_fields.push("tags");
    }
    if let Some(v) = body.get("visibility") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_VISIBILITIES.contains(&s) {
            return Err(ApiError::bad_request("공개 범위를 확인해 주세요."));
        }
        out.visibility = Some(s.to_string());
        out.touched_fields.push("visibility");
    }
    if let Some(v) = body.get("joinPolicy") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_JOIN_POLICIES.contains(&s) {
            return Err(ApiError::bad_request("가입 정책을 확인해 주세요."));
        }
        out.join_policy = Some(s.to_string());
        out.touched_fields.push("joinPolicy");
    }
    if let Some(v) = body.get("postingPolicy") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_POSTING_POLICIES.contains(&s) {
            return Err(ApiError::bad_request("게시 정책을 확인해 주세요."));
        }
        out.posting_policy = Some(s.to_string());
        out.touched_fields.push("postingPolicy");
    }
    if let Some(v) = body.get("rules") {
        out.rules = Some(clean_cafe_rules(Some(v)));
        out.touched_fields.push("rules");
    }
    if out.touched_fields.is_empty() {
        return Err(ApiError::bad_request("변경할 설정이 없어요."));
    }
    Ok(out)
}

pub(super) fn is_actively_banned(
    ledger: &CommunityLedger,
    cafe_id: &str,
    user_id: &str,
    now_ms: u64,
) -> bool {
    ledger.cafe_bans.iter().any(|b| {
        b.cafe_id == cafe_id
            && b.user_id == user_id
            && b.expires_at_ms.is_none_or(|exp| exp > now_ms)
    })
}

pub(super) fn viewer_state_for_cafe(
    ledger: &CommunityLedger,
    cafe_id: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> ViewerCafeState {
    let Some(uid) = viewer_id else {
        return ViewerCafeState {
            role: None,
            pending_request_id: None,
            banned: false,
        };
    };
    let banned = is_actively_banned(ledger, cafe_id, uid, now_ms);
    let role = ledger
        .cafe_members
        .iter()
        .find(|m| m.cafe_id == cafe_id && m.user_id == uid)
        .map(|m| m.role.clone());
    let pending_request_id = ledger
        .cafe_join_requests
        .iter()
        .find(|r| r.cafe_id == cafe_id && r.user_id == uid && r.status == "pending")
        .map(|r| r.id.clone());
    ViewerCafeState {
        role,
        pending_request_id,
        banned,
    }
}

pub(super) fn find_visible_cafe_by_slug<'a>(
    ledger: &'a CommunityLedger,
    slug: &str,
) -> Option<&'a CommunityCafeRecord> {
    let normalized = clean_inline(slug, 80);
    if normalized.is_empty() {
        return None;
    }
    ledger
        .cafes
        .iter()
        .find(|c| !c.hidden && c.slug == normalized)
}

pub(super) fn require_cafe<'a>(
    ledger: &'a CommunityLedger,
    slug: &str,
) -> Result<&'a CommunityCafeRecord, ApiError> {
    find_visible_cafe_by_slug(ledger, slug)
        .ok_or_else(|| ApiError::not_found("커뮤니티를 찾을 수 없어요."))
}

pub(super) fn effective_viewer_role(
    ledger: &CommunityLedger,
    cafe_id: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> Option<String> {
    let state = viewer_state_for_cafe(ledger, cafe_id, viewer_id, now_ms);
    if state.banned {
        None
    } else {
        state.role
    }
}

pub(super) fn require_manage_role<'a>(
    ledger: &'a CommunityLedger,
    slug: &str,
    actor_id: &str,
    now_ms: u64,
) -> Result<(&'a CommunityCafeRecord, String), ApiError> {
    let cafe = require_cafe(ledger, slug)?;
    let role = effective_viewer_role(ledger, &cafe.id, Some(actor_id), now_ms);
    if !can_manage_cafe(role.as_deref()) {
        return Err(ApiError::forbidden("커뮤니티 관리자만 변경할 수 있어요."));
    }
    Ok((cafe, role.unwrap_or_default()))
}

pub(super) fn require_moderate_role<'a>(
    ledger: &'a CommunityLedger,
    slug: &str,
    actor_id: &str,
    now_ms: u64,
) -> Result<(&'a CommunityCafeRecord, String), ApiError> {
    let cafe = require_cafe(ledger, slug)?;
    let role = effective_viewer_role(ledger, &cafe.id, Some(actor_id), now_ms);
    if !can_moderate_cafe(role.as_deref()) {
        return Err(ApiError::forbidden("커뮤니티 운영진만 처리할 수 있어요."));
    }
    Ok((cafe, role.unwrap_or_default()))
}

pub(super) fn assert_cafe_content_access<'a>(
    ledger: &'a CommunityLedger,
    slug: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> Result<&'a CommunityCafeRecord, ApiError> {
    let cafe = require_cafe(ledger, slug)?;
    let role = effective_viewer_role(ledger, &cafe.id, viewer_id, now_ms);
    if cafe.visibility != "public" && role.is_none() {
        return Err(ApiError::not_found("커뮤니티를 찾을 수 없어요."));
    }
    Ok(cafe)
}

pub(super) fn assert_cafe_posting_access(
    ledger: &CommunityLedger,
    slug: &str,
    user_id: &str,
    now_ms: u64,
) -> Result<CafeAccessScope, ApiError> {
    let cafe = assert_cafe_content_access(ledger, slug, Some(user_id), now_ms)?;
    if cafe.status != "active" {
        return Err(ApiError::forbidden(
            "보관된 커뮤니티에는 글이나 댓글을 작성할 수 없어요.",
        ));
    }
    let role = effective_viewer_role(ledger, &cafe.id, Some(user_id), now_ms);
    if !can_publish_cafe_post(role.as_deref(), &cafe.posting_policy) {
        return Err(ApiError::forbidden(if cafe.posting_policy == "staff" {
            "운영진만 글과 댓글을 작성할 수 있어요."
        } else {
            "가입한 회원만 글과 댓글을 작성할 수 있어요."
        }));
    }
    Ok(CafeAccessScope {
        cafe_id: cafe.id.clone(),
        target_slug: cafe.slug.clone(),
        name: cafe.name.clone(),
    })
}

pub(super) fn assert_cafe_post_access(
    ledger: &CommunityLedger,
    post_id: &str,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> Result<(String, String), ApiError> {
    let post = ledger
        .posts
        .iter()
        .find(|p| p.id == post_id && !p.hidden)
        .ok_or_else(|| ApiError::not_found("게시글을 찾을 수 없어요."))?;
    if post.scope == "cafe" {
        assert_cafe_content_access(ledger, &post.target_id, viewer_id, now_ms)?;
    }
    Ok((post.scope.clone(), post.target_id.clone()))
}

pub(super) fn accessible_cafe_slugs(
    ledger: &CommunityLedger,
    viewer_id: Option<&str>,
    now_ms: u64,
) -> HashSet<String> {
    ledger
        .cafes
        .iter()
        .filter(|c| {
            !c.hidden
                && (c.visibility == "public"
                    || effective_viewer_role(ledger, &c.id, viewer_id, now_ms).is_some())
        })
        .map(|c| c.slug.clone())
        .collect()
}

pub(super) fn project_cafe(
    ledger: &CommunityLedger,
    cafe: &CommunityCafeRecord,
    viewer_id: Option<&str>,
    profiles: &Profiles,
    now_ms: u64,
) -> Value {
    let state = viewer_state_for_cafe(ledger, &cafe.id, viewer_id, now_ms);
    let role = if state.banned { None } else { state.role };
    let viewer_can_view = cafe.visibility == "public" || role.is_some();
    let membership_state = if state.banned {
        "banned"
    } else if role.is_some() {
        "member"
    } else if state.pending_request_id.is_some() {
        "pending"
    } else {
        "none"
    };
    let member_count = ledger
        .cafe_members
        .iter()
        .filter(|m| m.cafe_id == cafe.id)
        .count();
    let post_count = ledger
        .posts
        .iter()
        .filter(|p| p.scope == "cafe" && p.target_id == cafe.slug && !p.hidden)
        .count();
    let owner_name = profiles
        .get(&cafe.created_by)
        .and_then(|p| p.name.as_deref())
        .unwrap_or("알 수 없음");

    json!({
        "id": cafe.id,
        "slug": cafe.slug,
        "name": cafe.name,
        "description": cafe.description,
        "genre": cafe.genre,
        "kind": cafe.kind,
        "tags": cafe.tags,
        "visibility": cafe.visibility,
        "joinPolicy": cafe.join_policy,
        "postingPolicy": cafe.posting_policy,
        "rules": cafe.rules,
        "status": cafe.status,
        "createdBy": cafe.created_by,
        "ownerName": owner_name,
        "memberCount": member_count,
        "postCount": post_count,
        "createdAt": format_iso8601_utc(cafe.created_at_ms),
        "updatedAt": format_iso8601_utc(cafe.updated_at_ms),
        "viewerIsMember": role.is_some(),
        "viewerRole": role,
        "viewerMembershipState": membership_state,
        "viewerJoinRequestId": state.pending_request_id,
        "viewerCanViewContent": viewer_can_view,
        "viewerCanManage": can_manage_cafe(role.as_deref()),
        "viewerCanModerate": can_moderate_cafe(role.as_deref()),
        "viewerCanPost": cafe.status == "active"
            && can_publish_cafe_post(role.as_deref(), &cafe.posting_policy),
    })
}

pub(super) fn push_moderation_log(
    ledger: &mut CommunityLedger,
    input: ModLogInput<'_>,
    now_ms: u64,
) {
    ledger.cafe_moderation_logs.push(CommunityCafeModerationLogRecord {
        id: random_uuid_v4(),
        cafe_id: input.cafe_id.to_string(),
        actor_id: input.actor_id.map(str::to_string),
        action: input.action.to_string(),
        target_user_id: input.target_user_id.map(str::to_string),
        target_post_id: input.target_post_id.map(str::to_string),
        metadata: input.metadata,
        created_at_ms: now_ms,
    });
}

pub(super) fn resolve_unique_slug(
    ledger: &CommunityLedger,
    name: &str,
    requested: Option<&str>,
) -> Result<String, ApiError> {
    let base = match requested {
        Some(r) if !r.is_empty() => r.to_string(),
        _ => slugify_cafe_name(name),
    };
    if base.is_empty() {
        return Err(ApiError::bad_request("커뮤니티 고유 주소를 만들 수 없어요."));
    }
    let mut candidate = base.clone();
    for _ in 0..6 {
        if !ledger.cafes.iter().any(|c| c.slug == candidate) {
            return Ok(candidate);
        }
        if requested.is_some() {
            return Err(conflict_msg("이미 사용 중인 커뮤니티 주소예요."));
        }
        let suffix = random_bytes(3)
            .map(|b| hex_encode(&b))
            .unwrap_or_else(|_| random_uuid_v4().chars().take(6).collect());
        let prefix: String = base.chars().take(53).collect();
        candidate = format!("{prefix}-{suffix}");
    }
    Err(conflict_msg(
        "고유 주소를 만들지 못했어요. 이름을 바꿔 다시 시도해 주세요.",
    ))
}
