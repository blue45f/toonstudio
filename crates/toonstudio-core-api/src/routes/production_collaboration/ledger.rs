#![forbid(unsafe_code)]
//! `production-collaboration` 영속 원장(`ProductionCollaborationLedger`), 휘발성 프레즌스 런타임 및
//! 공용 식별자·권한·결정론 지문(`fnv1a64`) 유틸리티.

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub const MAX_RECEIPTS_PER_BUCKET: usize = 2_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdempotencyReceipt {
    pub request_digest: String,
    pub response: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationFencedReceipt {
    pub request_digest: String,
    pub state: String, // "pending" | "succeeded" | "failed" | "uncertain"
    pub response: Option<Value>,
    pub external_id: Option<String>,
    pub error_code: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationRecord {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub description: String,
    pub owner_user_id: String,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationMemberRecord {
    pub organization_id: String,
    pub user_id: String,
    pub role: String, // "owner" | "admin" | "manager" | "member" | "guest"
    pub joined_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationInviteRecord {
    pub id: String,
    pub organization_id: String,
    pub email: String,
    pub role: String,
    pub token_hash: String,
    pub invited_by: String,
    pub inviter_name: String,
    pub expires_at: String,
    pub expires_at_ms: u64,
    pub accepted_at: Option<String>,
    pub accepted_by: Option<String>,
    pub revoked_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationNoticeRecord {
    pub id: String,
    pub organization_id: String,
    pub author_user_id: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgWorldviewRecord {
    pub id: String,
    pub organization_id: String,
    pub title: String,
    pub summary: String,
    pub revision: i64,
    pub created_by: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldviewCharacterRecord {
    pub id: String,
    pub worldview_id: String,
    pub name: String,
    pub role_title: String,
    pub faction: String,
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldviewWorkLinkRecord {
    pub worldview_id: String,
    pub work_id: String,
    pub permission: String, // "read" | "edit" | "approve"
    pub linked_by: String,
    pub linked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldviewChangeRecord {
    pub id: String,
    pub worldview_id: String,
    pub actor_user_id: String,
    pub action: String,
    pub summary: String,
    pub payload: Value,
    pub approved_by: Option<String>,
    pub approved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedLibraryItemRecord {
    pub id: String,
    pub kind: String, // "asset" | "brush" | "template"
    pub title: String,
    pub owner_user_id: String,
    pub scope: String, // "personal" | "work" | "team" | "organization" | "market"
    pub work_id: Option<String>,
    pub workspace_id: Option<String>,
    pub organization_id: Option<String>,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamWorkspaceRecord {
    pub id: String,
    pub name: String,
    pub owner_user_id: String,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamWorkspaceMemberRecord {
    pub workspace_id: String,
    pub user_id: String,
    pub role: String, // "owner" | "admin" | "member" | "guest"
    pub joined_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamWorkspaceInviteRecord {
    pub id: String,
    pub workspace_id: String,
    pub email: String,
    pub role: String,
    pub token_hash: String,
    pub invited_by: String,
    pub inviter_name: String,
    pub expires_at: String,
    pub expires_at_ms: u64,
    pub accepted_at: Option<String>,
    pub accepted_by: Option<String>,
    pub revoked_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamWorkspaceAuditRecord {
    pub id: i64,
    pub workspace_id: String,
    pub actor_user_id: String,
    pub action: String,
    pub detail: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageGateRecord {
    pub id: String,
    pub project_id: String,
    pub episode_id: String,
    pub stage_id: String, // "plan" | "storyboard" | "art"
    pub lead_reviewer_id: Option<String>,
    pub revision: i64,
    pub rounds: Vec<Value>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DivisionSliceRecord {
    pub id: String,
    pub project_id: String,
    pub episode_id: String,
    pub stage_code: String,
    pub data: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryLockRecord {
    pub project_id: String,
    pub asset_key: String,
    pub asset_format: String,
    pub holder_user_id: String,
    pub lock_reason: String,
    pub acquired_at: String,
    pub expires_at: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceCommentaryRecord {
    pub id: String,
    pub project_id: String,
    pub episode_id: String,
    pub author_user_id: String,
    pub object_path: Option<String>,
    pub sha256: Option<String>,
    pub mime_type: Option<String>,
    pub byte_size: usize,
    pub expires_at_ms: u64,
    pub deleted_at: Option<String>,
    pub delete_operation_id: Option<String>,
    pub track_meta: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthStateRecord {
    pub state_hash: String,
    pub project_id: String,
    pub actor_user_id: String,
    pub redirect_path: String,
    pub expires_at_ms: u64,
    pub consumed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleConnectionRecord {
    pub project_id: String,
    pub user_id: String,
    pub email: Option<String>,
    pub encrypted_tokens: String,
    pub scopes: Vec<String>,
    pub connected_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebPushSubscriptionRecord {
    pub endpoint_hash: String,
    pub project_id: String,
    pub user_id: String,
    pub endpoint: String,
    pub expiration_time: Option<i64>,
    pub p256dh: String,
    pub auth: String,
    pub created_at: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionCollaborationLedger {
    // 1. Organizations
    #[serde(default)]
    pub organizations: BTreeMap<String, OrganizationRecord>,
    #[serde(default)]
    pub org_members: BTreeMap<String, OrganizationMemberRecord>, // "{org_id}:{user_id}"
    #[serde(default)]
    pub org_invites: BTreeMap<String, OrganizationInviteRecord>,
    #[serde(default)]
    pub org_notices: BTreeMap<String, Vec<OrganizationNoticeRecord>>, // org_id -> notices
    #[serde(default)]
    pub org_linked_workspaces: BTreeMap<String, Vec<String>>, // org_id -> workspace_ids
    #[serde(default)]
    pub org_receipts: BTreeMap<String, IdempotencyReceipt>, // "{actor}:{mutation_id}"

    // 2. Worldviews & Shared Library
    #[serde(default)]
    pub worldviews: BTreeMap<String, OrgWorldviewRecord>,
    #[serde(default)]
    pub worldview_characters: BTreeMap<String, Vec<WorldviewCharacterRecord>>, // wv_id -> chars
    #[serde(default)]
    pub worldview_links: BTreeMap<String, Vec<WorldviewWorkLinkRecord>>, // wv_id -> links
    #[serde(default)]
    pub worldview_changes: BTreeMap<String, Vec<WorldviewChangeRecord>>, // wv_id -> changes
    #[serde(default)]
    pub shared_library_items: BTreeMap<String, SharedLibraryItemRecord>,

    // 3. Team Workspaces
    #[serde(default)]
    pub workspaces: BTreeMap<String, TeamWorkspaceRecord>,
    #[serde(default)]
    pub workspace_members: BTreeMap<String, TeamWorkspaceMemberRecord>, // "{ws_id}:{user_id}"
    #[serde(default)]
    pub workspace_invites: BTreeMap<String, TeamWorkspaceInviteRecord>,
    #[serde(default)]
    pub workspace_projects: BTreeMap<String, String>, // project_id -> workspace_id
    #[serde(default)]
    pub workspace_audits: BTreeMap<String, Vec<TeamWorkspaceAuditRecord>>, // ws_id -> entries
    #[serde(default)]
    pub next_workspace_audit_id: i64,
    #[serde(default)]
    pub workspace_receipts: BTreeMap<String, IdempotencyReceipt>,

    // 4. Stage Gates
    #[serde(default)]
    pub stage_gates: BTreeMap<String, StageGateRecord>, // "stage-gate:{ep}:{stage}"
    #[serde(default)]
    pub stage_gate_receipts: BTreeMap<String, IdempotencyReceipt>,

    // 5. Division OS & Voice Commentaries
    #[serde(default)]
    pub division_slices: BTreeMap<String, DivisionSliceRecord>,
    #[serde(default)]
    pub division_locks: BTreeMap<String, BinaryLockRecord>, // "{project_id}:{asset_key}"
    #[serde(default)]
    pub division_inspections: BTreeMap<String, Vec<Value>>, // slice_id -> inspections
    #[serde(default)]
    pub division_royalties: BTreeMap<String, Vec<Value>>, // project_id -> ledger entries
    #[serde(default)]
    pub division_stitched: BTreeMap<String, Value>, // "{project_id}:{ep}:{stage}" -> stitch result
    #[serde(default)]
    pub voice_commentaries: BTreeMap<String, VoiceCommentaryRecord>, // "{project_id}:{ep}:{track_id}"
    #[serde(default)]
    pub voice_receipts: BTreeMap<String, IdempotencyReceipt>,

    // 6. Production Projects & Public Reviews
    #[serde(default)]
    pub projects: BTreeMap<String, Value>, // project_id -> aggregate JSON
    #[serde(default)]
    pub project_by_work: BTreeMap<String, String>, // work_id -> project_id
    #[serde(default)]
    pub project_receipts: BTreeMap<String, IdempotencyReceipt>, // "{project_id}:{actor}:{mutation_id}"
    #[serde(default)]
    pub public_review_hits: BTreeMap<String, Vec<u64>>, // "{project_id}:{review_id}:{digest}" -> timestamps

    // 7. External Integrations
    #[serde(default)]
    pub google_oauth_states: BTreeMap<String, GoogleOAuthStateRecord>,
    #[serde(default)]
    pub google_connections: BTreeMap<String, GoogleConnectionRecord>, // "{project_id}:{user_id}"
    #[serde(default)]
    pub push_subscriptions: BTreeMap<String, WebPushSubscriptionRecord>, // "{project_id}:{endpoint_hash}"
    #[serde(default)]
    pub integration_receipts: BTreeMap<String, IntegrationFencedReceipt>,
    #[serde(default)]
    pub integration_daily_usage: BTreeMap<String, u64>, // "{utc_day}:{project_id}:{metric}"
}

impl Ledger for ProductionCollaborationLedger {
    const NAME: &'static str = "production_collaboration";
    fn valid(&self) -> bool {
        self.organizations.len() <= 50_000
            && self.workspaces.len() <= 50_000
            && self.projects.len() <= 50_000
    }
}

pub fn cap_receipt_map<V>(map: &mut BTreeMap<String, V>) {
    while map.len() >= MAX_RECEIPTS_PER_BUCKET {
        if let Some(first) = map.keys().next().cloned() {
            map.remove(&first);
        } else {
            break;
        }
    }
}

// --- 휘발성 프레즌스 런타임 (영속화 금지) ---

#[derive(Debug, Clone)]
pub struct PresenceEntry {
    pub owner_user_id: String,
    pub payload: Value,
    pub updated_at_ms: u64,
    pub session_id: String,
}

#[derive(Debug, Default)]
pub struct PresenceRoomState {
    pub presence_by_actor: BTreeMap<String, PresenceEntry>,
    pub live_views_by_actor: BTreeMap<String, PresenceEntry>,
}

#[derive(Debug, Default)]
pub struct PresenceRuntime {
    pub rooms: Mutex<BTreeMap<String, PresenceRoomState>>, // "{project_id}:{ep_id}:{page_id}"
}

impl PresenceRuntime {
    pub fn new() -> Self {
        Self::default()
    }
}

// --- 공용 검증 · 권한 · 결정론 지문 유틸리티 ---

#[derive(Debug, Clone)]
pub struct ProductionActor {
    pub id: String,
    pub email: String,
    pub email_verified: bool,
    pub name: String,
    pub role: String,
}

#[derive(Debug, Clone, Copy)]
pub struct WorkAccess {
    pub role: &'static str,
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage_members: bool,
}

impl WorkAccess {
    pub fn to_json(self) -> Value {
        json!({
            "role": self.role,
            "view": self.view,
            "comment": self.comment,
            "edit": self.edit,
            "manageMembers": self.manage_members,
        })
    }
}

pub fn resolve_production_actor(
    state: &CoreState,
    ctx: &RequestContext,
    missing_msg: &str,
) -> Result<ProductionActor, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::forbidden(missing_msg));
    };
    let Some(actor) = state.domain_actor(ctx)? else {
        return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
    };
    let user = state
        .storage
        .find_user_by_id(&actor.id)
        .filter(|u| u.status == "active" && u.session_version == session.session_version)
        .ok_or_else(|| ApiError::forbidden("활성 사용자 계정만 접근할 수 있어요."))?;
    let name = user
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| user.email.split('@').next().unwrap_or("창작자").to_string());
    Ok(ProductionActor {
        id: user.id,
        email: user.email.to_ascii_lowercase(),
        email_verified: user.email_verified_at.is_some(),
        name,
        role: actor.role,
    })
}

pub fn resolve_work_access(
    state: &CoreState,
    work_id: &str,
    actor_id: &str,
) -> Option<WorkAccess> {
    let guard = state.creator_studio.inner.read().ok()?;
    let work = guard.works.get(work_id)?;
    if work.author_id == actor_id {
        return Some(WorkAccess {
            role: "owner",
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
        });
    }
    let member = guard.team_members.get(work_id)?.iter().find(|m| {
        m.user_id == actor_id && matches!(m.status.as_str(), "active" | "accepted")
    })?;
    match member.role.as_str() {
        "owner" | "admin" => Some(WorkAccess {
            role: if member.role == "owner" { "owner" } else { "admin" },
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
        }),
        "editor" => Some(WorkAccess {
            role: "editor",
            view: true,
            comment: true,
            edit: true,
            manage_members: false,
        }),
        "commenter" => Some(WorkAccess {
            role: "commenter",
            view: true,
            comment: true,
            edit: false,
            manage_members: false,
        }),
        "viewer" => Some(WorkAccess {
            role: "viewer",
            view: true,
            comment: false,
            edit: false,
            manage_members: false,
        }),
        _ => None,
    }
}

pub fn is_valid_identity(raw: &str) -> bool {
    let s = raw.trim();
    let bytes = s.as_bytes();
    if bytes.is_empty() || bytes.len() > 160 || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

pub fn require_identity(raw: &str, label: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if !is_valid_identity(trimmed) {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    Ok(trimmed.to_string())
}

pub fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.trim().as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (i, &c) in b.iter().enumerate() {
        if matches!(i, 8 | 13 | 18 | 23) {
            if c != b'-' {
                return false;
            }
        } else if !c.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

pub fn require_uuid(val: Option<&Value>, label: &str) -> Result<String, ApiError> {
    let s = val.and_then(Value::as_str).map(str::trim).unwrap_or("");
    if !is_valid_uuid(s) {
        return Err(ApiError::bad_request(&format!("{label}은(는) 유효한 UUID여야 해요.")));
    }
    Ok(s.to_ascii_lowercase())
}

pub fn parse_json_object(req: &HttpRequest) -> Result<serde_json::Map<String, Value>, ApiError> {
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")),
    }
}

pub fn canonical_json_string(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = String::from("{");
            for (i, k) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).unwrap_or_default());
                out.push(':');
                out.push_str(&canonical_json_string(&map[*k]));
            }
            out.push('}');
            out
        }
        Value::Array(items) => {
            let mut out = String::from("[");
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&canonical_json_string(item));
            }
            out.push(']');
            out
        }
        _ => serde_json::to_string(value).unwrap_or_else(|_| "null".into()),
    }
}

pub fn canonical_digest(value: &Value) -> String {
    sha256_hex(canonical_json_string(value).as_bytes())
}

/// TypeScript `stableProductionFingerprint`와 100% 동일한 `fnv1a64:<16hex>` 지문 (정렬 JSON UTF-16 순회).
pub fn stable_production_fingerprint(value: &Value) -> String {
    let text = canonical_json_string(value);
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for unit in text.encode_utf16() {
        hash ^= u64::from(unit);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("fnv1a64:{hash:016x}")
}

pub fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

pub fn now_ms() -> u64 {
    unix_timestamp_ms()
}
