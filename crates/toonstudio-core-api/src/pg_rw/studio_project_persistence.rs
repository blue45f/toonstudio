#![forbid(unsafe_code)]
//! `studio_project_persistence` 6종 테이블 PostgreSQL 17 직접 R/W 저장소 (16개 HTTP 엔드포인트 패리티).
//!
//! - 정본 마이그레이션: `0165_studio_project_persistence.sql`, `0167_studio_project_member.sql`.
//! - 5종 문서 테이블 + `studio_project_member` (RLS 없음, 트리거 없음, 전 열 `timestamptz`).
//! - 조회 함수는 모두 순수 `SELECT`(`with_query_client`, 잠금 없음)로 동작하고,
//!   문서 저장은 `base_revision == 0` INSERT와 `base_revision > 0` 조건부 UPDATE로 낙관적 동시성을 보장한다.
//! - 런타임 DDL 금지, DB 오류 원문 비식별화.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const PROJECT_ID_MAX_CHARS: usize = 160;
pub const MAX_BASE_REVISION: i32 = 2_147_483_646;
pub const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_MEMBERS_LIMIT: i64 = 200;
pub const STAGE_IDS: [&str; 5] = ["keywords", "logline", "synopsis", "treatment", "scenario"];

const SQLSTATE_FOREIGN_KEY_VIOLATION: &str = "23503";
const SQLSTATE_CHECK_VIOLATION: &str = "23514";

const LOGIN_REQUIRED_MSG: &str = "로그인하면 프로젝트 문서를 동기화할 수 있어요.";
const INVALID_PROJECT_ID_MSG: &str = "프로젝트 식별자를 확인해 주세요.";
const INVALID_USER_ID_MSG: &str = "사용자 식별자를 확인해 주세요.";
const INVALID_DOC_MSG: &str = "문서 형식과 크기를 확인해 주세요.";
const INVALID_MEMBER_MSG: &str = "멤버 역할과 만료 시각을 확인해 주세요.";
const OWNER_AS_MEMBER_MSG: &str = "소유자는 멤버로 다시 초대할 수 없어요.";
const EXPIRY_PAST_MSG: &str = "게스트 만료 시각은 앞으로 정해 주세요.";
const PIPELINE_MISMATCH_MSG: &str = "단계 파이프라인의 작품 식별자가 프로젝트와 달라요.";
const FORBIDDEN_READ_DOC_MSG: &str = "이 프로젝트 문서를 읽을 권한이 없어요.";
const FORBIDDEN_SAVE_DOC_MSG: &str = "이 프로젝트 문서를 저장할 권한이 없어요.";
const FORBIDDEN_LIST_MEMBERS_MSG: &str = "이 프로젝트 멤버를 볼 권한이 없어요.";
const MEMBER_NOT_FOUND_MSG: &str = "철회할 멤버를 찾지 못했어요.";
const INVITE_NOT_FOUND_MSG: &str = "응답할 초대를 찾지 못했어요.";
const TARGET_USER_NOT_FOUND_MSG: &str = "초대할 사용자를 찾지 못했어요.";
const UNAVAILABLE_MSG: &str = "프로젝트 문서 저장소를 사용할 수 없어요.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProjectDocKind {
    StoryStructureMap,
    SceneCards,
    StoryStagePipeline,
    CandidateDecisions,
    IdentityAnchorBible,
}
struct DocTableSql {
    select_sql: &'static str,
    insert_sql: &'static str,
    update_sql: &'static str,
}

const STORY_STRUCTURE_MAP_SQL: DocTableSql = DocTableSql {
    select_sql: r#"SELECT owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_story_structure_map WHERE owner_id = $1::text AND project_id = $2::text"#,
    insert_sql: r#"INSERT INTO public.studio_story_structure_map (owner_id, project_id, revision, document) VALUES ($1::text, $2::text, 1, $3::jsonb) ON CONFLICT (owner_id, project_id) DO NOTHING RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
    update_sql: r#"UPDATE public.studio_story_structure_map SET revision = revision + 1, document = $4::jsonb, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND revision = $3::integer RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
};
const SCENE_CARDS_SQL: DocTableSql = DocTableSql {
    select_sql: r#"SELECT owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_scene_card_document WHERE owner_id = $1::text AND project_id = $2::text"#,
    insert_sql: r#"INSERT INTO public.studio_scene_card_document (owner_id, project_id, revision, document) VALUES ($1::text, $2::text, 1, $3::jsonb) ON CONFLICT (owner_id, project_id) DO NOTHING RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
    update_sql: r#"UPDATE public.studio_scene_card_document SET revision = revision + 1, document = $4::jsonb, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND revision = $3::integer RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
};
const STORY_STAGE_PIPELINE_SQL: DocTableSql = DocTableSql {
    select_sql: r#"SELECT owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_story_stage_pipeline WHERE owner_id = $1::text AND project_id = $2::text"#,
    insert_sql: r#"INSERT INTO public.studio_story_stage_pipeline (owner_id, project_id, revision, document) VALUES ($1::text, $2::text, 1, $3::jsonb) ON CONFLICT (owner_id, project_id) DO NOTHING RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
    update_sql: r#"UPDATE public.studio_story_stage_pipeline SET revision = revision + 1, document = $4::jsonb, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND revision = $3::integer RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
};
const CANDIDATE_DECISIONS_SQL: DocTableSql = DocTableSql {
    select_sql: r#"SELECT owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_candidate_decision_document WHERE owner_id = $1::text AND project_id = $2::text"#,
    insert_sql: r#"INSERT INTO public.studio_candidate_decision_document (owner_id, project_id, revision, document) VALUES ($1::text, $2::text, 1, $3::jsonb) ON CONFLICT (owner_id, project_id) DO NOTHING RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
    update_sql: r#"UPDATE public.studio_candidate_decision_document SET revision = revision + 1, document = $4::jsonb, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND revision = $3::integer RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
};
const IDENTITY_ANCHOR_BIBLE_SQL: DocTableSql = DocTableSql {
    select_sql: r#"SELECT owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_identity_anchor_bible WHERE owner_id = $1::text AND project_id = $2::text"#,
    insert_sql: r#"INSERT INTO public.studio_identity_anchor_bible (owner_id, project_id, revision, document) VALUES ($1::text, $2::text, 1, $3::jsonb) ON CONFLICT (owner_id, project_id) DO NOTHING RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
    update_sql: r#"UPDATE public.studio_identity_anchor_bible SET revision = revision + 1, document = $4::jsonb, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND revision = $3::integer RETURNING owner_id::text, project_id::text, revision::integer, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#,
};

const SELECT_MEMBER_FOR_ACCESS_SQL: &str = r#"SELECT owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (expires_at IS NULL OR expires_at > clock_timestamp()) FROM public.studio_project_member WHERE owner_id = $1::text AND project_id = $2::text AND user_id = $3::text"#;
const LIST_MEMBERS_SQL: &str = r#"SELECT owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_project_member WHERE owner_id = $1::text AND project_id = $2::text ORDER BY created_at ASC, user_id ASC LIMIT $3::bigint"#;
const UPSERT_MEMBER_SQL: &str = r#"INSERT INTO public.studio_project_member (owner_id, project_id, user_id, role, status, invited_by, expires_at) VALUES ($1::text, $2::text, $3::text, $4::text, 'pending', $5::text, $6::text::timestamptz) ON CONFLICT (owner_id, project_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = CASE WHEN studio_project_member.status IN ('declined', 'revoked') THEN 'pending' ELSE studio_project_member.status END, invited_by = EXCLUDED.invited_by, expires_at = EXCLUDED.expires_at, updated_at = clock_timestamp() RETURNING owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const REVOKE_MEMBER_SQL: &str = r#"UPDATE public.studio_project_member SET status = 'revoked', updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND user_id = $3::text AND status <> 'revoked' RETURNING owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const RESPOND_MEMBER_INVITE_SQL: &str = r#"UPDATE public.studio_project_member SET status = $4::text, updated_at = clock_timestamp() WHERE owner_id = $1::text AND project_id = $2::text AND user_id = $3::text AND status = 'pending' AND ($4::text <> 'active' OR "expires_at" IS NULL OR "expires_at" > clock_timestamp()) RETURNING owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_SHARED_PROJECTS_SQL: &str = r#"SELECT owner_id::text, project_id::text, user_id::text, role::text, status::text, invited_by::text, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.studio_project_member WHERE user_id = $1::text AND status IN ('pending', 'active') ORDER BY updated_at DESC LIMIT $2::bigint"#;
const SELECT_CLOCK_MS_SQL: &str = r#"SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint"#;

impl ProjectDocKind {
    pub fn from_segment(seg: &str) -> Option<Self> {
        match seg {
            "story-structure-map" => Some(Self::StoryStructureMap),
            "scene-cards" => Some(Self::SceneCards),
            "story-stage-pipeline" => Some(Self::StoryStagePipeline),
            "candidate-decisions" => Some(Self::CandidateDecisions),
            "identity-anchor-bible" => Some(Self::IdentityAnchorBible),
            _ => None,
        }
    }
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::StoryStructureMap => "story-structure-map",
            Self::SceneCards => "scene-cards",
            Self::StoryStagePipeline => "story-stage-pipeline",
            Self::CandidateDecisions => "candidate-decisions",
            Self::IdentityAnchorBible => "identity-anchor-bible",
        }
    }
    pub const fn label_ko(self) -> &'static str {
        match self {
            Self::StoryStructureMap => "구조 지도",
            Self::SceneCards => "장면 카드",
            Self::StoryStagePipeline => "단계 파이프라인",
            Self::CandidateDecisions => "후보 결정",
            Self::IdentityAnchorBible => "정체성 앵커 바이블",
        }
    }
    const fn table_sql(self) -> &'static DocTableSql {
        match self {
            Self::StoryStructureMap => &STORY_STRUCTURE_MAP_SQL,
            Self::SceneCards => &SCENE_CARDS_SQL,
            Self::StoryStagePipeline => &STORY_STAGE_PIPELINE_SQL,
            Self::CandidateDecisions => &CANDIDATE_DECISIONS_SQL,
            Self::IdentityAnchorBible => &IDENTITY_ANCHOR_BIBLE_SQL,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPermissions {
    pub read: bool,
    pub write_documents: bool,
    pub comment: bool,
    pub decide_review: bool,
    pub manage_members: bool,
    pub create_share_link: bool,
}
const NO_PERMISSIONS: ProjectPermissions = ProjectPermissions {
    read: false, write_documents: false, comment: false, decide_review: false, manage_members: false, create_share_link: false,
};
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProjectAccess {
    pub role: Option<&'static str>,
    pub permissions: ProjectPermissions,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMemberRecord {
    pub owner_id: String,
    pub project_id: String,
    pub user_id: String,
    pub role: String,
    pub status: String,
    pub invited_by: Option<String>,
    pub expires_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocumentView {
    pub owner_id: String,
    pub project_id: String,
    pub revision: i32,
    pub document: Value,
    pub updated_at: Option<String>,
    pub role: String,
    pub permissions: ProjectPermissions,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAccessView {
    pub owner_id: String,
    pub project_id: String,
    pub actor_id: String,
    pub role: Option<String>,
    pub permissions: ProjectPermissions,
}
#[derive(Debug, Clone)]
pub struct SaveProjectDocumentInput {
    pub project_id: String,
    pub expected_owner_id: String,
    pub base_revision: i32,
    pub document: Value,
}
#[derive(Debug, Clone)]
pub struct SaveProjectMemberInput {
    pub role: String,
    pub expires_at: Option<String>,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}
fn map_write_err(err: tokio_postgres::Error, fk_msg: &'static str) -> PgRwError {
    match err.as_db_error().map(|e| e.code().code()) {
        Some(SQLSTATE_FOREIGN_KEY_VIOLATION) => PgRwError::NotFound(fk_msg.into()),
        Some(SQLSTATE_CHECK_VIOLATION) => PgRwError::BadRequest(INVALID_MEMBER_MSG.into()),
        _ => unavailable(),
    }
}
fn has_control_chars(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = u32::from(ch);
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    })
}
fn validate_id(raw: &str, err_msg: &'static str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if count == 0 || count > PROJECT_ID_MAX_CHARS || has_control_chars(trimmed) {
        return Err(PgRwError::BadRequest(err_msg.into()));
    }
    Ok(trimmed.to_string())
}
fn require_actor(actor_id: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || trimmed.chars().count() > PROJECT_ID_MAX_CHARS || has_control_chars(trimmed) {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}
fn resolve_owner_opt(owner_id: Option<&str>, actor: &str) -> Result<String, PgRwError> {
    match owner_id.filter(|s| !s.is_empty()) {
        Some(raw) => validate_id(raw, INVALID_USER_ID_MSG),
        None => Ok(actor.to_string()),
    }
}
pub fn permissions_for_role(role: &str) -> Option<(&'static str, ProjectPermissions)> {
    match role {
        "owner" => Some(("owner", ProjectPermissions { read: true, write_documents: true, comment: true, decide_review: true, manage_members: true, create_share_link: true })),
        "editor" => Some(("editor", ProjectPermissions { read: true, write_documents: true, comment: true, decide_review: false, manage_members: false, create_share_link: false })),
        "reviewer" => Some(("reviewer", ProjectPermissions { read: true, write_documents: false, comment: true, decide_review: true, manage_members: false, create_share_link: false })),
        "guest" => Some(("guest", ProjectPermissions { read: true, write_documents: false, comment: true, decide_review: true, manage_members: false, create_share_link: false })),
        _ => None,
    }
}
pub fn resolve_access_from_db(actor_id: &str, owner_id: &str, member_row: Option<(&ProjectMemberRecord, bool)>) -> ProjectAccess {
    if actor_id.trim().is_empty() || owner_id.trim().is_empty() {
        return ProjectAccess { role: None, permissions: NO_PERMISSIONS };
    }
    if actor_id == owner_id {
        return ProjectAccess { role: Some("owner"), permissions: permissions_for_role("owner").map_or(NO_PERMISSIONS, |(_, p)| p) };
    }
    let Some((member, is_unexpired)) = member_row else {
        return ProjectAccess { role: None, permissions: NO_PERMISSIONS };
    };
    if member.user_id != actor_id || member.status != "active" || !is_unexpired {
        return ProjectAccess { role: None, permissions: NO_PERMISSIONS };
    }
    match permissions_for_role(&member.role) {
        Some((role, permissions)) if role != "owner" => ProjectAccess { role: Some(role), permissions },
        _ => ProjectAccess { role: None, permissions: NO_PERMISSIONS },
    }
}
pub fn empty_document(kind: ProjectDocKind, project_id: &str) -> Value {
    match kind {
        ProjectDocKind::StoryStructureMap => json!({ "version": 1, "nodes": [], "relations": [] }),
        ProjectDocKind::SceneCards => json!({ "version": 1, "cards": [] }),
        ProjectDocKind::StoryStagePipeline => {
            let mut stages = Map::new();
            for id in STAGE_IDS {
                stages.insert(id.to_string(), json!({ "stageId": id, "status": "empty", "text": "", "revision": 0, "stale": false, "updatedAt": 0, "decisions": [] }));
            }
            json!({ "version": 1, "workId": project_id, "stages": stages })
        }
        ProjectDocKind::CandidateDecisions => json!({ "version": 1, "groups": [] }),
        ProjectDocKind::IdentityAnchorBible => json!({ "version": 1, "anchors": [] }),
    }
}
fn decode_member(row: &Row) -> Result<ProjectMemberRecord, PgRwError> {
    Ok(ProjectMemberRecord {
        owner_id: row.try_get(0).map_err(|_| unavailable())?,
        project_id: row.try_get(1).map_err(|_| unavailable())?,
        user_id: row.try_get(2).map_err(|_| unavailable())?,
        role: row.try_get(3).map_err(|_| unavailable())?,
        status: row.try_get(4).map_err(|_| unavailable())?,
        invited_by: row.try_get(5).map_err(|_| unavailable())?,
        expires_at: row.try_get(6).map_err(|_| unavailable())?,
        created_at: row.try_get(7).map_err(|_| unavailable())?,
        updated_at: row.try_get(8).map_err(|_| unavailable())?,
    })
}
fn decode_doc_view(row: &Row, access: ProjectAccess) -> Result<ProjectDocumentView, PgRwError> {
    let revision: i32 = row.try_get(2).map_err(|_| unavailable())?;
    let document: Value = row.try_get(3).map_err(|_| unavailable())?;
    if revision < 1 || !document.is_object() {
        return Err(unavailable());
    }
    Ok(ProjectDocumentView {
        owner_id: row.try_get(0).map_err(|_| unavailable())?,
        project_id: row.try_get(1).map_err(|_| unavailable())?,
        revision,
        document,
        updated_at: row.try_get(4).map_err(|_| unavailable())?,
        role: access.role.unwrap_or("guest").to_string(),
        permissions: access.permissions,
    })
}
fn empty_doc_view(kind: ProjectDocKind, owner_id: &str, project_id: &str, access: ProjectAccess) -> ProjectDocumentView {
    ProjectDocumentView {
        owner_id: owner_id.to_string(),
        project_id: project_id.to_string(),
        revision: 0,
        document: empty_document(kind, project_id),
        updated_at: None,
        role: access.role.unwrap_or("guest").to_string(),
        permissions: access.permissions,
    }
}
fn same_decision(a: &Value, b: &Value) -> bool {
    a.get("kind") == b.get("kind") && a.get("decidedBy") == b.get("decidedBy")
        && a.get("decidedAt") == b.get("decidedAt") && a.get("note") == b.get("note")
}
/// 단계 결정은 append-only, 서버가 `decidedBy`/`decidedAt`을 찍고 본문 불변 규칙을 강제한다.
pub fn sanitize_stage_pipeline_save(
    current: &Value,
    next: &Value,
    actor_id: &str,
    can_write_documents: bool,
    can_decide_review: bool,
    now_ms: i64,
) -> Result<Value, PgRwError> {
    let mut sanitized = next.clone();
    let cur_stages = current.get("stages").and_then(Value::as_object).ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()))?;
    let next_stages = sanitized.get_mut("stages").and_then(Value::as_object_mut).ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()))?;
    for stage_id in STAGE_IDS {
        let cur = cur_stages.get(stage_id).ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()))?;
        let nxt = next_stages.get_mut(stage_id).ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()))?;
        let cur_dec = cur.get("decisions").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
        let nxt_dec = nxt.get("decisions").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
        if nxt_dec.len() < cur_dec.len() || !cur_dec.iter().zip(nxt_dec.iter()).all(|(a, b)| same_decision(a, b)) {
            return Err(PgRwError::Forbidden("단계 결정 기록은 지우거나 고칠 수 없어요.".into()));
        }
        let added = &nxt_dec[cur_dec.len()..];
        if added.len() > 1 {
            return Err(PgRwError::Forbidden("단계 결정은 한 번에 한 건만 남길 수 있어요.".into()));
        }
        if added.len() == 1 && !can_decide_review {
            return Err(PgRwError::Forbidden("승인·수정 요청 결정은 검토 권한이 있어야 해요.".into()));
        }
        let cur_status = cur.get("status").and_then(Value::as_str).unwrap_or("");
        let nxt_status = nxt.get("status").and_then(Value::as_str).unwrap_or("");
        let decision = added.first();
        if decision.is_some_and(|d| d.get("kind").and_then(Value::as_str) != Some(nxt_status)) {
            return Err(PgRwError::Forbidden("단계 상태가 결정 내용과 달라요.".into()));
        }
        if matches!(nxt_status, "approved" | "changes-requested") && cur_status != nxt_status && decision.is_none() {
            return Err(PgRwError::Forbidden("승인·수정 요청 상태는 결정 기록과 함께만 바꿀 수 있어요.".into()));
        }
        let text_changed = nxt.get("text") != cur.get("text");
        if !can_write_documents {
            if text_changed || nxt.get("revision") != cur.get("revision") || nxt.get("stale") != cur.get("stale") {
                return Err(PgRwError::Forbidden("검토 역할은 단계 본문을 고칠 수 없어요.".into()));
            }
            if decision.is_none() && nxt_status != cur_status {
                return Err(PgRwError::Forbidden("검토 역할은 결정 없이 단계 상태를 바꿀 수 없어요.".into()));
            }
        } else if text_changed && matches!(nxt_status, "approved" | "changes-requested") && decision.is_none() {
            return Err(PgRwError::Forbidden("본문을 고치면 승인 상태를 유지할 수 없어요. 초안으로 되돌려 주세요.".into()));
        }
        if let Some(mut stamped) = decision.cloned() {
            let Some(obj) = stamped.as_object_mut() else {
                return Err(PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()));
            };
            obj.insert("decidedBy".into(), json!(actor_id));
            obj.insert("decidedAt".into(), json!(now_ms));
            let mut merged = cur_dec.to_vec();
            merged.push(stamped);
            if let Some(nxt_obj) = nxt.as_object_mut() {
                nxt_obj.insert("decisions".into(), Value::Array(merged));
            }
        }
    }
    Ok(sanitized)
}
async fn resolve_access_on_client(client: &PgRwClient<'_>, actor_id: &str, owner_id: &str, project_id: &str) -> Result<ProjectAccess, PgRwError> {
    if actor_id == owner_id {
        return Ok(resolve_access_from_db(actor_id, owner_id, None));
    }
    let Some(row) = client.query_opt(SELECT_MEMBER_FOR_ACCESS_SQL, &[&owner_id, &project_id, &actor_id]).await.map_err(|_| unavailable())? else {
        return Ok(resolve_access_from_db(actor_id, owner_id, None));
    };
    let member = decode_member(&row)?;
    let is_unexpired: bool = row.try_get(9).map_err(|_| unavailable())?;
    Ok(resolve_access_from_db(actor_id, owner_id, Some((&member, is_unexpired))))
}
async fn db_now_ms_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<i64, PgRwError> {
    tx.query_opt(SELECT_CLOCK_MS_SQL, &[]).await.map_err(|_| unavailable())?
        .ok_or_else(unavailable)?
        .try_get(0).map_err(|_| unavailable())
}

/// `GET /api/studio/projects/:projectId/access`
pub fn get_project_access(pool: &PgRwPool, actor_id: &str, project_id: &str, owner_id: Option<&str>) -> Result<ProjectAccessView, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let owner = resolve_owner_opt(owner_id, &actor)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = resolve_access_on_client(&client, &actor, &owner, &project).await?;
            Ok(ProjectAccessView { owner_id: owner, project_id: project, actor_id: actor, role: access.role.map(str::to_string), permissions: access.permissions })
        })
    })
}
/// `GET /api/studio/projects/:projectId/<kind>` (5종 문서 조회, 순수 `SELECT`).
pub fn get_project_document(pool: &PgRwPool, kind: ProjectDocKind, actor_id: &str, project_id: &str, owner_id: Option<&str>) -> Result<ProjectDocumentView, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let owner = resolve_owner_opt(owner_id, &actor)?;
    let select_sql = kind.table_sql().select_sql;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = resolve_access_on_client(&client, &actor, &owner, &project).await?;
            if !access.permissions.read {
                return Err(PgRwError::Forbidden(FORBIDDEN_READ_DOC_MSG.into()));
            }
            match client.query_opt(select_sql, &[&owner, &project]).await.map_err(|_| unavailable())? {
                Some(row) => decode_doc_view(&row, access),
                None => Ok(empty_doc_view(kind, &owner, &project, access)),
            }
        })
    })
}
/// `PUT /api/studio/projects/:projectId/<kind>` (5종 문서 낙관적 동시성 저장).
pub fn save_project_document(pool: &PgRwPool, kind: ProjectDocKind, actor_id: &str, input: SaveProjectDocumentInput) -> Result<ProjectDocumentView, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(&input.project_id, INVALID_PROJECT_ID_MSG)?;
    let owner = validate_id(&input.expected_owner_id, INVALID_USER_ID_MSG)?;
    if !(0..=MAX_BASE_REVISION).contains(&input.base_revision) || !input.document.is_object() {
        return Err(PgRwError::BadRequest(INVALID_DOC_MSG.into()));
    }
    let encoded_len = serde_json::to_vec(&input.document).map_err(|_| PgRwError::BadRequest(INVALID_DOC_MSG.into()))?.len();
    if encoded_len > MAX_DOCUMENT_BYTES {
        return Err(PgRwError::BadRequest(INVALID_DOC_MSG.into()));
    }
    if kind == ProjectDocKind::StoryStagePipeline && input.document.get("workId").and_then(Value::as_str) != Some(project.as_str()) {
        return Err(PgRwError::BadRequest(PIPELINE_MISMATCH_MSG.into()));
    }
    let sql = kind.table_sql();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = resolve_access_on_client(&PgRwClient::Tx(tx), &actor, &owner, &project).await?;
            let allowed = if kind == ProjectDocKind::StoryStagePipeline {
                access.permissions.write_documents || access.permissions.decide_review
            } else {
                access.permissions.write_documents
            };
            if !allowed {
                return Err(PgRwError::Forbidden(FORBIDDEN_SAVE_DOC_MSG.into()));
            }
            let final_doc = if kind == ProjectDocKind::StoryStagePipeline {
                let current_row = tx.query_opt(sql.select_sql, &[&owner, &project]).await.map_err(|_| unavailable())?;
                let current_rev = match current_row.as_ref() {
                    Some(row) => row.try_get::<_, i32>(2).map_err(|_| unavailable())?,
                    None => 0,
                };
                if current_rev != input.base_revision {
                    let latest = match current_row {
                        Some(row) => decode_doc_view(&row, access)?,
                        None => empty_doc_view(kind, &owner, &project, access),
                    };
                    return Err(PgRwError::Conflict {
                        code: Some("project_document_revision_conflict".into()),
                        message: format!("다른 화면에서 {} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.", kind.label_ko()),
                        details: Some(json!({ "latest": latest })),
                    });
                }
                let current_doc = match current_row {
                    Some(row) => row.try_get::<_, Value>(3).map_err(|_| unavailable())?,
                    None => empty_document(kind, &project),
                };
                let now_ms = db_now_ms_tx(tx).await?;
                sanitize_stage_pipeline_save(&current_doc, &input.document, &actor, access.permissions.write_documents, access.permissions.decide_review, now_ms)?
            } else {
                input.document
            };
            let saved = if input.base_revision == 0 {
                tx.query_opt(sql.insert_sql, &[&owner, &project, &final_doc]).await.map_err(|e| map_write_err(e, TARGET_USER_NOT_FOUND_MSG))?
            } else {
                tx.query_opt(sql.update_sql, &[&owner, &project, &input.base_revision, &final_doc]).await.map_err(|e| map_write_err(e, TARGET_USER_NOT_FOUND_MSG))?
            };
            if let Some(row) = saved {
                return decode_doc_view(&row, access);
            }
            let latest = match tx.query_opt(sql.select_sql, &[&owner, &project]).await.map_err(|_| unavailable())? {
                Some(row) => decode_doc_view(&row, access)?,
                None => empty_doc_view(kind, &owner, &project, access),
            };
            Err(PgRwError::Conflict {
                code: Some("project_document_revision_conflict".into()),
                message: format!("다른 화면에서 {} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.", kind.label_ko()),
                details: Some(json!({ "latest": latest })),
            })
        })
    })
}
/// `GET /api/studio/projects/:projectId/members` (순수 `SELECT`).
pub fn list_project_members(pool: &PgRwPool, actor_id: &str, project_id: &str, owner_id: Option<&str>) -> Result<Vec<ProjectMemberRecord>, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let owner = resolve_owner_opt(owner_id, &actor)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let access = resolve_access_on_client(&client, &actor, &owner, &project).await?;
            if !access.permissions.read {
                return Err(PgRwError::Forbidden(FORBIDDEN_LIST_MEMBERS_MSG.into()));
            }
            let rows = client.query(LIST_MEMBERS_SQL, &[&owner, &project, &MAX_MEMBERS_LIMIT]).await.map_err(|_| unavailable())?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(decode_member(row)?);
            }
            Ok(out)
        })
    })
}
/// `PUT /api/studio/projects/:projectId/members/:memberId` (소유자 전용 멤버 초대/역할 변경).
pub fn save_project_member(pool: &PgRwPool, actor_id: &str, project_id: &str, member_id: &str, input: SaveProjectMemberInput) -> Result<ProjectMemberRecord, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let member = validate_id(member_id, INVALID_USER_ID_MSG)?;
    if member == actor {
        return Err(PgRwError::BadRequest(OWNER_AS_MEMBER_MSG.into()));
    }
    if !matches!(input.role.as_str(), "editor" | "reviewer" | "guest") {
        return Err(PgRwError::BadRequest(INVALID_MEMBER_MSG.into()));
    }
    let parsed_exp_ms = match input.expires_at.as_deref() {
        Some(raw) if !has_control_chars(raw) => Some(parse_iso8601_ms(raw).ok_or_else(|| PgRwError::BadRequest(INVALID_MEMBER_MSG.into()))?),
        Some(_) => return Err(PgRwError::BadRequest(INVALID_MEMBER_MSG.into())),
        None => None,
    };
    let eff_expiry = if input.role == "guest" { input.expires_at } else { None };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if let Some(exp_ms) = parsed_exp_ms {
                if exp_ms <= db_now_ms_tx(tx).await? {
                    return Err(PgRwError::BadRequest(EXPIRY_PAST_MSG.into()));
                }
            }
            let row = tx.query_opt(UPSERT_MEMBER_SQL, &[&actor, &project, &member, &input.role, &actor, &eff_expiry])
                .await.map_err(|e| map_write_err(e, TARGET_USER_NOT_FOUND_MSG))?.ok_or_else(unavailable)?;
            decode_member(&row)
        })
    })
}
/// `DELETE /api/studio/projects/:projectId/members/:memberId` (소유자 전용 철회).
pub fn revoke_project_member(pool: &PgRwPool, actor_id: &str, project_id: &str, member_id: &str) -> Result<ProjectMemberRecord, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let member = validate_id(member_id, INVALID_USER_ID_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(REVOKE_MEMBER_SQL, &[&actor, &project, &member])
                .await.map_err(|e| map_write_err(e, MEMBER_NOT_FOUND_MSG))?
                .ok_or_else(|| PgRwError::NotFound(MEMBER_NOT_FOUND_MSG.into()))?;
            decode_member(&row)
        })
    })
}
/// `POST /api/studio/projects/:projectId/members/respond` (초대 수락/거절).
pub fn respond_project_member_invite(pool: &PgRwPool, actor_id: &str, project_id: &str, owner_id: &str, accept: bool) -> Result<ProjectMemberRecord, PgRwError> {
    let actor = require_actor(actor_id)?;
    let project = validate_id(project_id, INVALID_PROJECT_ID_MSG)?;
    let owner = validate_id(owner_id, INVALID_USER_ID_MSG)?;
    let next_status = if accept { "active" } else { "declined" };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(RESPOND_MEMBER_INVITE_SQL, &[&owner, &project, &actor, &next_status])
                .await.map_err(|e| map_write_err(e, INVITE_NOT_FOUND_MSG))?
                .ok_or_else(|| PgRwError::NotFound(INVITE_NOT_FOUND_MSG.into()))?;
            decode_member(&row)
        })
    })
}
/// `GET /api/studio/shared-projects` (순수 `SELECT`).
pub fn list_shared_projects(pool: &PgRwPool, actor_id: &str) -> Result<Vec<ProjectMemberRecord>, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_SHARED_PROJECTS_SQL, &[&actor, &MAX_MEMBERS_LIMIT]).await.map_err(|_| unavailable())?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(decode_member(row)?);
            }
            Ok(out)
        })
    })
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use super::*;

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) {
                return true;
            }
            offset = end;
        }
        false
    }
    fn assert_sequential(sql: &str) {
        let (mut found, bytes, mut i) = (BTreeSet::new(), sql.as_bytes(), 0);
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end].is_ascii_digit() {
                    end += 1;
                }
                if end > start {
                    let n: usize = sql[start..end].parse().unwrap();
                    assert!(n >= 1);
                    found.insert(n);
                    i = end;
                    continue;
                }
            }
            i += 1;
        }
        if let Some(&max_n) = found.iter().next_back() {
            assert_eq!(found, (1..=max_n).collect::<BTreeSet<_>>(), "gap in {sql}");
        }
    }

    #[test]
    fn all_doc_and_member_sql_are_ddl_free_ro_lock_free_and_sequential() {
        let all_docs = [&STORY_STRUCTURE_MAP_SQL, &SCENE_CARDS_SQL, &STORY_STAGE_PIPELINE_SQL, &CANDIDATE_DECISIONS_SQL, &IDENTITY_ANCHOR_BIBLE_SQL];
        let mut ro_sqls = vec![SELECT_MEMBER_FOR_ACCESS_SQL, LIST_MEMBERS_SQL, LIST_SHARED_PROJECTS_SQL, SELECT_CLOCK_MS_SQL];
        let mut all_sqls = ro_sqls.clone();
        all_sqls.extend([UPSERT_MEMBER_SQL, REVOKE_MEMBER_SQL, RESPOND_MEMBER_INVITE_SQL]);
        for t in all_docs {
            ro_sqls.push(t.select_sql);
            all_sqls.extend([t.select_sql, t.insert_sql, t.update_sql]);
        }
        for sql in all_sqls {
            assert!(!sql.contains(';'));
            assert_sequential(sql);
            let upper = sql.to_ascii_uppercase();
            for kw in ["CREATE", "ALTER", "DROP", "TRUNCATE", "GRANT", "REVOKE", "LOCK TABLE"] {
                assert!(!has_keyword(&upper, kw), "DDL {kw} in {sql}");
            }
        }
        for sql in ro_sqls {
            let upper = sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "must start with SELECT: {sql}");
            for kw in ["INSERT", "UPDATE", "DELETE", "FOR UPDATE", "FOR SHARE"] {
                assert!(!has_keyword(&upper, kw), "RO violation {kw} in {sql}");
            }
        }
        assert!(UPSERT_MEMBER_SQL.contains("studio_project_member.status IN ('declined', 'revoked')"));
        assert!(RESPOND_MEMBER_INVITE_SQL.contains("status = 'pending'"));
        assert!(REVOKE_MEMBER_SQL.contains("status <> 'revoked'"));
    }

    #[test]
    fn access_matrix_stage_sanitizer_and_error_redaction() {
        let member = ProjectMemberRecord {
            owner_id: "owner".into(), project_id: "proj".into(), user_id: "u1".into(),
            role: "reviewer".into(), status: "active".into(), invited_by: Some("owner".into()),
            expires_at: None, created_at: "2026-12-01T00:00:00.000Z".into(), updated_at: "2026-12-01T00:00:00.000Z".into(),
        };
        assert_eq!(resolve_access_from_db("owner", "owner", None).role, Some("owner"));
        assert_eq!(resolve_access_from_db("u1", "owner", Some((&member, true))).role, Some("reviewer"));
        assert_eq!(resolve_access_from_db("u1", "owner", Some((&member, false))).role, None);
        let cur = empty_document(ProjectDocKind::StoryStagePipeline, "proj");
        let mut nxt = cur.clone();
        nxt["stages"]["keywords"]["status"] = json!("approved");
        nxt["stages"]["keywords"]["decisions"] = json!([{ "kind": "approved", "decidedBy": "spoof", "decidedAt": 1, "note": "ok" }]);
        let sanitized = sanitize_stage_pipeline_save(&cur, &nxt, "rev-1", false, true, 999).unwrap();
        assert_eq!(sanitized["stages"]["keywords"]["decisions"][0]["decidedBy"], json!("rev-1"));
        assert_eq!(sanitized["stages"]["keywords"]["decisions"][0]["decidedAt"], json!(999));
        assert!(sanitize_stage_pipeline_save(&cur, &nxt, "ed-1", true, false, 999).is_err());
        let msg = unavailable().to_string();
        assert!(!msg.contains("postgres://") && !msg.contains("SQLSTATE"));
    }
}
