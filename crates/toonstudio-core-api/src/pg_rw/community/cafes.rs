#![forbid(unsafe_code)]
//! 게시판 목록(`/api/community/boards`) 및 카페 CRUD(`/api/community/cafes*`) 6개 라우트 PG17 직접 구현.

use std::collections::{HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::catalog_store::GENRES;
use crate::crypto::{format_iso8601_utc, hex_encode, random_bytes, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::sql;
use super::{
    can_manage_cafe, can_moderate_cafe, can_publish_cafe_post, clean_inline, clean_multiline,
    conflict_err, decode_err, encode_json_text, escape_like_pattern, map_community_pg_error,
    optional_viewer_id, parse_enum, parse_json_string_array, parse_limit_usize, require_user_401,
    slugify_cafe_name, unique_violation_constraint, value_as_string, CAFE_NOT_FOUND_MSG,
    COMMUNITY_CAFE_JOIN_POLICIES, COMMUNITY_CAFE_KINDS, COMMUNITY_CAFE_POSTING_POLICIES,
    COMMUNITY_CAFE_ROLES, COMMUNITY_CAFE_VISIBILITIES, LOGIN_REQUIRED_MSG, MAX_OWNED_COMMUNITIES,
};

const MAX_CAFE_NAME: usize = 40;
const MAX_CAFE_DESC: usize = 500;
const MAX_CAFE_TAGS: usize = 8;
const MAX_CAFE_TAG: usize = 24;
const MAX_CAFE_RULES: usize = 12;
const MAX_RULE_TITLE: usize = 60;
const MAX_RULE_DESC: usize = 300;

#[derive(Debug, Clone, Default)]
pub struct ListCafesQuery<'a> {
    pub genre: Option<&'a str>,
    pub kind: Option<&'a str>,
    pub query: Option<&'a str>,
    pub sort: Option<&'a str>,
    pub mine_only: bool,
    pub viewer_id: Option<&'a str>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct ViewerCafeState {
    pub role: Option<String>,
    pub pending_request_id: Option<String>,
    pub banned: bool,
}

impl ViewerCafeState {
    pub fn effective_role(&self) -> Option<&str> {
        if self.banned {
            None
        } else {
            self.role.as_deref()
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct CafeRow {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub genre: String,
    pub kind: String,
    pub tags: Vec<String>,
    pub visibility: String,
    pub join_policy: String,
    pub posting_policy: String,
    pub rules: Value,
    pub status: String,
    pub created_by: String,
    pub owner_name: Option<String>,
    pub member_count: i64,
    pub post_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

impl CafeRow {
    pub fn from_row(r: &Row) -> Result<Self, PgRwError> {
        let tags_raw: String = r.try_get(6).map_err(decode_err)?;
        let rules_raw: String = r.try_get(10).map_err(decode_err)?;
        Ok(Self {
            id: r.try_get(0).map_err(decode_err)?,
            slug: r.try_get(1).map_err(decode_err)?,
            name: r.try_get(2).map_err(decode_err)?,
            description: r.try_get(3).map_err(decode_err)?,
            genre: r.try_get(4).map_err(decode_err)?,
            kind: r.try_get(5).map_err(decode_err)?,
            tags: clean_tags_vec(parse_json_string_array(&tags_raw)),
            visibility: r.try_get(7).map_err(decode_err)?,
            join_policy: r.try_get(8).map_err(decode_err)?,
            posting_policy: r.try_get(9).map_err(decode_err)?,
            rules: normalize_rules_value(&serde_json::from_str::<Value>(&rules_raw).unwrap_or(Value::Null)),
            status: r.try_get(11).map_err(decode_err)?,
            created_by: r.try_get(12).map_err(decode_err)?,
            owner_name: r.try_get(13).map_err(decode_err)?,
            member_count: r.try_get(14).map_err(decode_err)?,
            post_count: r.try_get(15).map_err(decode_err)?,
            created_at: r.try_get(16).map_err(decode_err)?,
            updated_at: r.try_get(17).map_err(decode_err)?,
        })
    }

    pub fn project(&self, state: &ViewerCafeState) -> Value {
        let role = state.effective_role();
        let status = if self.status == "archived" { "archived" } else { "active" };
        let visibility = if self.visibility == "private" { "private" } else { "public" };
        let posting_policy = if self.posting_policy == "staff" { "staff" } else { "members" };
        let viewer_can_view = visibility == "public" || role.is_some();
        let membership_state = if state.banned {
            "banned"
        } else if role.is_some() {
            "member"
        } else if state.pending_request_id.is_some() {
            "pending"
        } else {
            "none"
        };
        json!({
            "id": self.id,
            "slug": self.slug,
            "name": self.name,
            "description": self.description,
            "genre": self.genre,
            "kind": parse_enum(&self.kind, &COMMUNITY_CAFE_KINDS, "genre"),
            "tags": self.tags,
            "visibility": visibility,
            "joinPolicy": parse_enum(&self.join_policy, &COMMUNITY_CAFE_JOIN_POLICIES, "open"),
            "postingPolicy": posting_policy,
            "rules": self.rules,
            "status": status,
            "createdBy": self.created_by,
            "ownerName": self.owner_name.as_deref().unwrap_or("알 수 없음"),
            "memberCount": self.member_count,
            "postCount": self.post_count,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
            "viewerIsMember": role.is_some(),
            "viewerRole": role,
            "viewerMembershipState": membership_state,
            "viewerJoinRequestId": state.pending_request_id,
            "viewerCanViewContent": viewer_can_view,
            "viewerCanManage": can_manage_cafe(role),
            "viewerCanModerate": can_moderate_cafe(role),
            "viewerCanPost": status == "active" && can_publish_cafe_post(role, posting_policy),
        })
    }
}

struct CafeCreateInput {
    name: String,
    slug: Option<String>,
    description: String,
    genre: String,
    kind: String,
    tags: Vec<String>,
    visibility: String,
    join_policy: String,
    posting_policy: String,
    rules: Value,
}

#[derive(Default)]
struct CafeUpdatePatch {
    name: Option<String>,
    description: Option<String>,
    genre: Option<String>,
    kind: Option<String>,
    tags: Option<Vec<String>>,
    visibility: Option<String>,
    join_policy: Option<String>,
    posting_policy: Option<String>,
    rules: Option<Value>,
    touched: Vec<&'static str>,
}

fn clean_tags_vec(raw_items: Vec<String>) -> Vec<String> {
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

fn clean_cafe_tags(val: Option<&Value>) -> Vec<String> {
    let raw_items = match val {
        Some(Value::Array(arr)) => arr.iter().map(|v| value_as_string(Some(v))).collect(),
        Some(Value::String(s)) => s.split([',', '\n']).map(str::to_string).collect(),
        _ => Vec::new(),
    };
    clean_tags_vec(raw_items)
}

fn normalize_rules_value(val: &Value) -> Value {
    let Some(arr) = val.as_array() else {
        return Value::Array(Vec::new());
    };
    let mut out = Vec::new();
    for (idx, item) in arr.iter().enumerate() {
        let obj = item.as_object();
        let title = clean_inline(&value_as_string(obj.and_then(|m| m.get("title"))), MAX_RULE_TITLE);
        if title.is_empty() {
            continue;
        }
        let description = clean_multiline(&value_as_string(obj.and_then(|m| m.get("description"))), MAX_RULE_DESC);
        out.push(json!({ "id": format!("rule-{}", idx + 1), "title": title, "description": description }));
        if out.len() >= MAX_CAFE_RULES {
            break;
        }
    }
    Value::Array(out)
}

fn parse_create_enum(val: Option<&Value>, allowed: &[&str], fallback: &str, err_msg: &str) -> Result<String, PgRwError> {
    match val {
        None | Some(Value::Null) => Ok(fallback.to_string()),
        Some(Value::String(s)) if s.is_empty() => Ok(fallback.to_string()),
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => Ok(s.clone()),
        _ => Err(PgRwError::BadRequest(err_msg.to_string())),
    }
}

fn validate_cafe_create_input(body: &Map<String, Value>) -> Result<CafeCreateInput, PgRwError> {
    let name = clean_inline(&value_as_string(body.get("name")), MAX_CAFE_NAME);
    let description = clean_multiline(&value_as_string(body.get("description")), MAX_CAFE_DESC);
    let genre = clean_inline(&value_as_string(body.get("genre")), 30);
    let custom_slug = clean_inline(&value_as_string(body.get("slug")), 60);
    if name.chars().count() < 2 {
        return Err(PgRwError::BadRequest("커뮤니티 이름은 2자 이상 입력해 주세요.".into()));
    }
    if description.chars().count() < 2 {
        return Err(PgRwError::BadRequest("커뮤니티 소개를 2자 이상 입력해 주세요.".into()));
    }
    if !genre.is_empty() && !GENRES.contains(&genre.as_str()) {
        return Err(PgRwError::BadRequest("지원하지 않는 장르예요.".into()));
    }
    if !custom_slug.is_empty() && slugify_cafe_name(&custom_slug) != custom_slug.to_lowercase() {
        return Err(PgRwError::BadRequest("고유 주소는 한글, 영문, 숫자와 하이픈만 사용할 수 있어요.".into()));
    }
    Ok(CafeCreateInput {
        name,
        slug: (!custom_slug.is_empty()).then(|| slugify_cafe_name(&custom_slug)),
        description,
        genre,
        kind: parse_create_enum(body.get("kind"), &COMMUNITY_CAFE_KINDS, "genre", "지원하지 않는 커뮤니티 유형이에요.")?,
        tags: clean_cafe_tags(body.get("tags")),
        visibility: parse_create_enum(body.get("visibility"), &COMMUNITY_CAFE_VISIBILITIES, "public", "공개 범위를 확인해 주세요.")?,
        join_policy: parse_create_enum(body.get("joinPolicy"), &COMMUNITY_CAFE_JOIN_POLICIES, "open", "가입 정책을 확인해 주세요.")?,
        posting_policy: parse_create_enum(body.get("postingPolicy"), &COMMUNITY_CAFE_POSTING_POLICIES, "members", "게시 정책을 확인해 주세요.")?,
        rules: body.get("rules").map_or_else(|| json!([]), normalize_rules_value),
    })
}

fn validate_cafe_update_input(body: &Map<String, Value>) -> Result<CafeUpdatePatch, PgRwError> {
    let mut out = CafeUpdatePatch::default();
    if let Some(v) = body.get("name") {
        let name = clean_inline(&value_as_string(Some(v)), MAX_CAFE_NAME);
        if name.chars().count() < 2 {
            return Err(PgRwError::BadRequest("커뮤니티 이름은 2자 이상 입력해 주세요.".into()));
        }
        out.name = Some(name);
        out.touched.push("name");
    }
    if let Some(v) = body.get("description") {
        let desc = clean_multiline(&value_as_string(Some(v)), MAX_CAFE_DESC);
        if desc.chars().count() < 2 {
            return Err(PgRwError::BadRequest("커뮤니티 소개를 2자 이상 입력해 주세요.".into()));
        }
        out.description = Some(desc);
        out.touched.push("description");
    }
    if let Some(v) = body.get("genre") {
        let genre = clean_inline(&value_as_string(Some(v)), 30);
        if !genre.is_empty() && !GENRES.contains(&genre.as_str()) {
            return Err(PgRwError::BadRequest("지원하지 않는 장르예요.".into()));
        }
        out.genre = Some(genre);
        out.touched.push("genre");
    }
    if let Some(v) = body.get("kind") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_KINDS.contains(&s) {
            return Err(PgRwError::BadRequest("지원하지 않는 커뮤니티 유형이에요.".into()));
        }
        out.kind = Some(s.to_string());
        out.touched.push("kind");
    }
    if let Some(v) = body.get("tags") {
        out.tags = Some(clean_cafe_tags(Some(v)));
        out.touched.push("tags");
    }
    if let Some(v) = body.get("visibility") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_VISIBILITIES.contains(&s) {
            return Err(PgRwError::BadRequest("공개 범위를 확인해 주세요.".into()));
        }
        out.visibility = Some(s.to_string());
        out.touched.push("visibility");
    }
    if let Some(v) = body.get("joinPolicy") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_JOIN_POLICIES.contains(&s) {
            return Err(PgRwError::BadRequest("가입 정책을 확인해 주세요.".into()));
        }
        out.join_policy = Some(s.to_string());
        out.touched.push("joinPolicy");
    }
    if let Some(v) = body.get("postingPolicy") {
        let s = v.as_str().unwrap_or("");
        if !COMMUNITY_CAFE_POSTING_POLICIES.contains(&s) {
            return Err(PgRwError::BadRequest("게시 정책을 확인해 주세요.".into()));
        }
        out.posting_policy = Some(s.to_string());
        out.touched.push("postingPolicy");
    }
    if let Some(v) = body.get("rules") {
        out.rules = Some(normalize_rules_value(v));
        out.touched.push("rules");
    }
    if out.touched.is_empty() {
        return Err(PgRwError::BadRequest("변경할 설정이 없어요.".into()));
    }
    Ok(out)
}

pub(crate) async fn load_cafe_by_slug_client(client: &PgRwClient<'_>, slug: &str) -> Result<Option<CafeRow>, PgRwError> {
    let normalized = clean_inline(slug, 80);
    if normalized.is_empty() || normalized.contains('\0') {
        return Ok(None);
    }
    let row = client.query_opt(sql::SELECT_CAFE_BY_SLUG_CLIENT_SQL, &[&normalized]).await.map_err(map_community_pg_error)?;
    row.as_ref().map(CafeRow::from_row).transpose()
}

pub(crate) async fn load_cafe_by_slug_tx_for_update(tx: &Transaction<'_>, slug: &str) -> Result<CafeRow, PgRwError> {
    let normalized = clean_inline(slug, 80);
    if normalized.is_empty() || normalized.contains('\0') {
        return Err(PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()));
    }
    let row = tx.query_opt(sql::SELECT_CAFE_BY_SLUG_FOR_UPDATE_SQL, &[&normalized]).await.map_err(map_community_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
    CafeRow::from_row(&row)
}

pub(crate) async fn load_cafe_by_id_tx(tx: &Transaction<'_>, cafe_id: &str) -> Result<CafeRow, PgRwError> {
    let row = tx.query_opt(sql::SELECT_CAFE_BY_ID_FOR_READ_SQL, &[&cafe_id]).await.map_err(map_community_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
    CafeRow::from_row(&row)
}

pub(crate) async fn load_viewer_state_client(client: &PgRwClient<'_>, cafe_id: &str, viewer_id: Option<&str>) -> Result<ViewerCafeState, PgRwError> {
    let Some(uid) = viewer_id else {
        return Ok(ViewerCafeState::default());
    };
    let banned = client.query_opt(sql::SELECT_ACTIVE_BAN_CLIENT_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?.is_some();
    let role = client.query_opt(sql::SELECT_CAFE_MEMBER_CLIENT_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?
        .map(|r| r.try_get::<_, String>(0).map_err(decode_err)).transpose()?
        .map(|raw| parse_enum(&raw, &COMMUNITY_CAFE_ROLES, "member").to_string());
    let pending_request_id = client.query_opt(sql::SELECT_PENDING_REQUEST_CLIENT_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?
        .map(|r| r.try_get::<_, String>(0).map_err(decode_err)).transpose()?;
    Ok(ViewerCafeState { role, pending_request_id, banned })
}

pub(crate) async fn load_viewer_state_tx(tx: &Transaction<'_>, cafe_id: &str, viewer_id: Option<&str>) -> Result<ViewerCafeState, PgRwError> {
    let Some(uid) = viewer_id else {
        return Ok(ViewerCafeState::default());
    };
    let banned = tx.query_opt(sql::SELECT_ACTIVE_BAN_CLIENT_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?.is_some();
    let role = tx.query_opt(sql::SELECT_CAFE_MEMBER_FOR_SHARE_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?
        .map(|r| r.try_get::<_, String>(0).map_err(decode_err)).transpose()?
        .map(|raw| parse_enum(&raw, &COMMUNITY_CAFE_ROLES, "member").to_string());
    let pending_request_id = tx.query_opt(sql::SELECT_PENDING_REQUEST_CLIENT_SQL, &[&cafe_id, &uid]).await.map_err(map_community_pg_error)?
        .map(|r| r.try_get::<_, String>(0).map_err(decode_err)).transpose()?;
    Ok(ViewerCafeState { role, pending_request_id, banned })
}

async fn load_viewer_states_batch_client(client: &PgRwClient<'_>, cafe_ids: &[String], viewer_id: &str) -> Result<HashMap<String, ViewerCafeState>, PgRwError> {
    let mut map: HashMap<String, ViewerCafeState> = cafe_ids.iter().map(|id| (id.clone(), ViewerCafeState::default())).collect();
    if cafe_ids.is_empty() {
        return Ok(map);
    }
    let ids_vec = cafe_ids.to_vec();
    for r in client.query(sql::LIST_VIEWER_CAFE_MEMBERSHIPS_SQL, &[&ids_vec, &viewer_id]).await.map_err(map_community_pg_error)? {
        let cid: String = r.try_get(0).map_err(decode_err)?;
        let raw_role: String = r.try_get(1).map_err(decode_err)?;
        if let Some(st) = map.get_mut(&cid) {
            st.role = Some(parse_enum(&raw_role, &COMMUNITY_CAFE_ROLES, "member").to_string());
        }
    }
    for r in client.query(sql::LIST_VIEWER_CAFE_REQUESTS_SQL, &[&ids_vec, &viewer_id]).await.map_err(map_community_pg_error)? {
        let cid: String = r.try_get(0).map_err(decode_err)?;
        let rid: String = r.try_get(1).map_err(decode_err)?;
        if let Some(st) = map.get_mut(&cid) {
            st.pending_request_id = Some(rid);
        }
    }
    for r in client.query(sql::LIST_VIEWER_CAFE_BANS_SQL, &[&ids_vec, &viewer_id]).await.map_err(map_community_pg_error)? {
        let cid: String = r.try_get(0).map_err(decode_err)?;
        if let Some(st) = map.get_mut(&cid) {
            st.banned = true;
        }
    }
    Ok(map)
}

pub(crate) async fn require_manage_role_client(client: &PgRwClient<'_>, slug: &str, actor_id: &str) -> Result<(CafeRow, String), PgRwError> {
    let cafe = load_cafe_by_slug_client(client, slug).await?.ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
    let state = load_viewer_state_client(client, &cafe.id, Some(actor_id)).await?;
    let role = state.effective_role().filter(|r| can_manage_cafe(Some(r)))
        .ok_or_else(|| PgRwError::Forbidden("커뮤니티 관리자만 변경할 수 있어요.".into()))?.to_string();
    Ok((cafe, role))
}

pub(crate) async fn require_manage_role_tx(tx: &Transaction<'_>, slug: &str, actor_id: &str) -> Result<(CafeRow, String), PgRwError> {
    let cafe = load_cafe_by_slug_tx_for_update(tx, slug).await?;
    let state = load_viewer_state_tx(tx, &cafe.id, Some(actor_id)).await?;
    let role = state.effective_role().filter(|r| can_manage_cafe(Some(r)))
        .ok_or_else(|| PgRwError::Forbidden("커뮤니티 관리자만 변경할 수 있어요.".into()))?.to_string();
    Ok((cafe, role))
}

pub(crate) async fn require_moderate_role_client(client: &PgRwClient<'_>, slug: &str, actor_id: &str) -> Result<(CafeRow, String), PgRwError> {
    let cafe = load_cafe_by_slug_client(client, slug).await?.ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
    let state = load_viewer_state_client(client, &cafe.id, Some(actor_id)).await?;
    let role = state.effective_role().filter(|r| can_moderate_cafe(Some(r)))
        .ok_or_else(|| PgRwError::Forbidden("커뮤니티 운영진만 처리할 수 있어요.".into()))?.to_string();
    Ok((cafe, role))
}

pub(crate) async fn require_moderate_role_tx(tx: &Transaction<'_>, slug: &str, actor_id: &str) -> Result<(CafeRow, String), PgRwError> {
    let cafe = load_cafe_by_slug_tx_for_update(tx, slug).await?;
    let state = load_viewer_state_tx(tx, &cafe.id, Some(actor_id)).await?;
    let role = state.effective_role().filter(|r| can_moderate_cafe(Some(r)))
        .ok_or_else(|| PgRwError::Forbidden("커뮤니티 운영진만 처리할 수 있어요.".into()))?.to_string();
    Ok((cafe, role))
}

pub(crate) async fn assert_cafe_content_access_client(client: &PgRwClient<'_>, slug: &str, viewer_id: Option<&str>) -> Result<CafeRow, PgRwError> {
    let cafe = load_cafe_by_slug_client(client, slug).await?.ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
    let state = load_viewer_state_client(client, &cafe.id, viewer_id).await?;
    if cafe.visibility != "public" && state.effective_role().is_none() {
        return Err(PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()));
    }
    Ok(cafe)
}

pub(crate) async fn assert_cafe_content_access_tx(tx: &Transaction<'_>, slug: &str, viewer_id: Option<&str>) -> Result<(CafeRow, ViewerCafeState), PgRwError> {
    let cafe = load_cafe_by_slug_tx_for_update(tx, slug).await?;
    let state = load_viewer_state_tx(tx, &cafe.id, viewer_id).await?;
    if cafe.visibility != "public" && state.effective_role().is_none() {
        return Err(PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()));
    }
    Ok((cafe, state))
}

pub(crate) async fn assert_cafe_posting_access_tx(tx: &Transaction<'_>, slug: &str, user_id: &str) -> Result<CafeRow, PgRwError> {
    let (cafe, state) = assert_cafe_content_access_tx(tx, slug, Some(user_id)).await?;
    if cafe.status != "active" {
        return Err(PgRwError::Forbidden("보관된 커뮤니티에는 글이나 댓글을 작성할 수 없어요.".into()));
    }
    if !can_publish_cafe_post(state.effective_role(), &cafe.posting_policy) {
        return Err(PgRwError::Forbidden(if cafe.posting_policy == "staff" {
            "운영진만 글과 댓글을 작성할 수 있어요.".into()
        } else {
            "가입한 회원만 글과 댓글을 작성할 수 있어요.".into()
        }));
    }
    Ok(cafe)
}

pub(crate) async fn insert_moderation_log_tx(
    tx: &Transaction<'_>,
    cafe_id: &str,
    actor_id: Option<&str>,
    action: &str,
    target_user_id: Option<&str>,
    target_post_id: Option<&str>,
    metadata: &Value,
) -> Result<(), PgRwError> {
    let log_id = random_uuid_v4();
    let metadata_text = encode_json_text(metadata);
    tx.execute(
        sql::INSERT_MODERATION_LOG_SQL,
        &[&log_id, &cafe_id, &actor_id, &action, &target_user_id, &target_post_id, &metadata_text],
    )
    .await
    .map_err(map_community_pg_error)?;
    Ok(())
}

async fn resolve_unique_slug_tx(tx: &Transaction<'_>, name: &str, requested: Option<&str>) -> Result<String, PgRwError> {
    let base = match requested {
        Some(r) if !r.is_empty() => r.to_string(),
        _ => slugify_cafe_name(name),
    };
    if base.is_empty() {
        return Err(PgRwError::BadRequest("커뮤니티 고유 주소를 만들 수 없어요.".into()));
    }
    let mut candidate = base.clone();
    for _ in 0..6 {
        let exists = tx.query_opt(sql::CHECK_CAFE_SLUG_EXISTS_SQL, &[&candidate]).await.map_err(map_community_pg_error)?.is_some();
        if !exists {
            return Ok(candidate);
        }
        if requested.is_some() {
            return Err(conflict_err("이미 사용 중인 커뮤니티 주소예요."));
        }
        let suffix = random_bytes(3).map(|b| hex_encode(&b)).unwrap_or_else(|_| random_uuid_v4().chars().take(6).collect());
        let prefix: String = base.chars().take(53).collect();
        candidate = format!("{prefix}-{suffix}");
    }
    Err(conflict_err("고유 주소를 만들지 못했어요. 이름을 바꿔 다시 시도해 주세요."))
}

/// 1. `GET /api/community/boards`
pub fn list_boards(pool: &PgRwPool, scope: Option<&str>, query: Option<&str>, sort: Option<&str>, limit: usize, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let safe_scope = scope.filter(|s| matches!(*s, "title" | "author" | "pencafe" | "cafe" | "all")).unwrap_or("all").to_string();
    let safe_sort = if sort == Some("recent") { "recent" } else { "popular" };
    let safe_limit = parse_limit_usize(limit, 100);
    let viewer = optional_viewer_id(viewer_id).unwrap_or_default();
    let search_like = query.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).map(|s| format!("%{}%", escape_like_pattern(&s))).unwrap_or_default();
    let sql_text = if safe_sort == "recent" { sql::LIST_BOARDS_RECENT_SQL } else { sql::LIST_BOARDS_POPULAR_SQL };
    let limit_i64 = safe_limit as i64;
    let items: Vec<Value> = pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client.query(sql_text, &[&viewer, &safe_scope, &search_like, &limit_i64]).await.map_err(map_community_pg_error)?;
            rows.iter().map(|r| {
                Ok(json!({
                    "scope": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "targetId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "targetLabel": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "postCount": r.try_get::<_, i64>(3).map_err(decode_err)?,
                    "replyCount": r.try_get::<_, i64>(4).map_err(decode_err)?,
                    "latestPostAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                }))
            }).collect()
        })
    })?;
    Ok(json!({
        "items": items,
        "meta": {
            "scope": scope.filter(|s| matches!(*s, "title" | "author" | "pencafe" | "cafe" | "all")).unwrap_or("all"),
            "sort": safe_sort,
            "limit": safe_limit,
            "total": items.len(),
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }
    }))
}

/// 2. `GET /api/community/cafes`
pub fn list_cafes(pool: &PgRwPool, query: &ListCafesQuery<'_>) -> Result<Value, PgRwError> {
    let viewer_opt = optional_viewer_id(query.viewer_id);
    if query.mine_only && viewer_opt.is_none() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    let sort = if query.sort == Some("recent") { "recent" } else { "popular" };
    let genre = clean_inline(query.genre.unwrap_or(""), 30);
    let kind = query.kind.filter(|k| COMMUNITY_CAFE_KINDS.contains(k)).unwrap_or("").to_string();
    let search_like = {
        let s = clean_inline(query.query.unwrap_or(""), 80).to_lowercase();
        if s.is_empty() { String::new() } else { format!("%{}%", escape_like_pattern(&s)) }
    };
    let limit_i64 = query.limit.unwrap_or(40).clamp(1, 100) as i64;
    let mine_only = query.mine_only;
    let viewer_param = viewer_opt.clone().unwrap_or_default();
    let sql_text = if sort == "recent" { sql::LIST_CAFES_RECENT_SQL } else { sql::LIST_CAFES_POPULAR_SQL };

    let items: Vec<Value> = pool.with_query_client(|client| {
        Box::pin(async move {
            let rows: Vec<CafeRow> = client
                .query(sql_text, &[&viewer_param, &mine_only, &genre, &kind, &search_like, &limit_i64])
                .await.map_err(map_community_pg_error)?.iter().map(CafeRow::from_row).collect::<Result<_, _>>()?;
            let states = if let Some(ref uid) = viewer_opt {
                let ids: Vec<String> = rows.iter().map(|c| c.id.clone()).collect();
                load_viewer_states_batch_client(&client, &ids, uid).await?
            } else {
                HashMap::new()
            };
            let mut out = Vec::with_capacity(rows.len());
            for row in rows {
                let st = states.get(&row.id).cloned().unwrap_or_default();
                let is_member = st.effective_role().is_some();
                let is_pending = !st.banned && !is_member && st.pending_request_id.is_some();
                if row.visibility == "public" || is_member || (mine_only && is_pending) {
                    out.push(row.project(&st));
                }
            }
            Ok(out)
        })
    })?;
    Ok(json!({
        "items": items,
        "meta": { "sort": sort, "total": items.len(), "generatedAt": format_iso8601_utc(unix_timestamp_ms()) }
    }))
}

/// 3. `GET /api/community/cafes/:slug`
pub fn get_cafe(pool: &PgRwPool, slug: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let trimmed = slug.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("slug 필요".into()));
    }
    let slug_owned = trimmed.to_string();
    let viewer = optional_viewer_id(viewer_id);
    pool.with_query_client(|client| {
        Box::pin(async move {
            let cafe = load_cafe_by_slug_client(&client, &slug_owned).await?.ok_or_else(|| PgRwError::NotFound(CAFE_NOT_FOUND_MSG.to_string()))?;
            let state = load_viewer_state_client(&client, &cafe.id, viewer.as_deref()).await?;
            Ok(cafe.project(&state))
        })
    })
}

/// 4. `POST /api/community/cafes`
pub fn create_cafe(pool: &PgRwPool, user_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let input = validate_cafe_create_input(body)?;
    let tags_json = encode_json_text(&json!(input.tags));
    let rules_json = encode_json_text(&input.rules);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let user_ok = tx.query_opt(sql::SELECT_ACTIVE_USER_FOR_UPDATE_SQL, &[&actor]).await.map_err(map_community_pg_error)?;
            if user_ok.is_none() {
                return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
            }
            let owned_row = tx.query_opt(sql::COUNT_OWNED_ACTIVE_CAFES_SQL, &[&actor]).await.map_err(map_community_pg_error)?;
            let owned_count: i64 = owned_row.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
            if owned_count >= MAX_OWNED_COMMUNITIES {
                return Err(conflict_err(&format!("한 계정은 활성 커뮤니티를 최대 {MAX_OWNED_COMMUNITIES}개까지 운영할 수 있어요.")));
            }
            let slug = resolve_unique_slug_tx(tx, &input.name, input.slug.as_deref()).await?;
            let cafe_id = random_uuid_v4();
            tx.execute(sql::INSERT_CAFE_SQL, &[&cafe_id, &slug, &input.name, &input.description, &input.genre, &input.kind, &tags_json, &input.visibility, &input.join_policy, &input.posting_policy, &rules_json, &actor])
                .await.map_err(|err| {
                    if unique_violation_constraint(&err).is_some() {
                        conflict_err("이미 사용 중인 커뮤니티 주소예요.")
                    } else {
                        map_community_pg_error(err)
                    }
                })?;
            tx.execute(sql::INSERT_CAFE_MEMBER_SQL, &[&cafe_id, &actor, &"owner"]).await.map_err(map_community_pg_error)?;
            insert_moderation_log_tx(tx, &cafe_id, Some(&actor), "community-created", None, None, &json!({ "visibility": input.visibility, "joinPolicy": input.join_policy })).await?;
            let cafe = load_cafe_by_id_tx(tx, &cafe_id).await?;
            let state = load_viewer_state_tx(tx, &cafe_id, Some(&actor)).await?;
            Ok(cafe.project(&state))
        })
    })
}

/// 5. `PATCH /api/community/cafes/:slug`
pub fn update_cafe(pool: &PgRwPool, slug: &str, actor_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let patch = validate_cafe_update_input(body)?;
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_tx(tx, &slug_owned, &actor).await?;
            if cafe.status == "archived" {
                return Err(PgRwError::Forbidden("보관된 커뮤니티 설정은 변경할 수 없어요.".into()));
            }
            let name = patch.name.unwrap_or(cafe.name);
            let description = patch.description.unwrap_or(cafe.description);
            let genre = patch.genre.unwrap_or(cafe.genre);
            let kind = patch.kind.unwrap_or(cafe.kind);
            let tags_json = encode_json_text(&json!(patch.tags.unwrap_or(cafe.tags)));
            let visibility = patch.visibility.unwrap_or(cafe.visibility);
            let join_policy = patch.join_policy.unwrap_or(cafe.join_policy);
            let posting_policy = patch.posting_policy.unwrap_or(cafe.posting_policy);
            let rules_json = encode_json_text(&patch.rules.unwrap_or(cafe.rules));
            tx.execute(sql::UPDATE_CAFE_SQL, &[&cafe.id, &name, &description, &genre, &kind, &tags_json, &visibility, &join_policy, &posting_policy, &rules_json])
                .await.map_err(map_community_pg_error)?;
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "settings-updated", None, None, &json!({ "fields": patch.touched.join(",") })).await?;
            let refreshed = load_cafe_by_id_tx(tx, &cafe.id).await?;
            let state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            Ok(refreshed.project(&state))
        })
    })
}

/// 6. `DELETE /api/community/cafes/:slug`
pub fn archive_cafe(pool: &PgRwPool, slug: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let cafe = load_cafe_by_slug_tx_for_update(tx, &slug_owned).await?;
            let state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            if state.effective_role() != Some("owner") {
                return Err(PgRwError::Forbidden("소유자만 커뮤니티를 보관할 수 있어요.".into()));
            }
            if cafe.status != "archived" {
                tx.execute(sql::ARCHIVE_CAFE_SQL, &[&cafe.id]).await.map_err(map_community_pg_error)?;
                insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "community-archived", None, None, &crate::http_types::json_empty_object()).await?;
            }
            let refreshed = load_cafe_by_id_tx(tx, &cafe.id).await?;
            let refreshed_state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            Ok(refreshed.project(&refreshed_state))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_cafe_create_and_update_inputs() {
        let mut create = Map::new();
        create.insert("name".into(), json!("작화 스터디"));
        create.insert("description".into(), json!("선화 연습 모임"));
        create.insert("kind".into(), json!("study"));
        create.insert("slug".into(), json!("draw-study-1"));
        let parsed = validate_cafe_create_input(&create).unwrap();
        assert_eq!(parsed.slug.as_deref(), Some("draw-study-1"));
        assert_eq!(parsed.kind, "study");
        assert_eq!(parsed.visibility, "public");

        create.insert("slug".into(), json!("bad/slug!"));
        assert!(matches!(validate_cafe_create_input(&create), Err(PgRwError::BadRequest(_))));
        assert!(matches!(validate_cafe_update_input(&Map::new()), Err(PgRwError::BadRequest(_))));
    }
}
