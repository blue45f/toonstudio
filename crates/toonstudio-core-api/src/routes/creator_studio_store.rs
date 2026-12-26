#![forbid(unsafe_code)]
//! 창작 스튜디오(`/api/creator/*`) 인메모리·상태 저장소 및 권한 도우미.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};
use std::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkRecord {
    pub id: String,
    pub author_id: String,
    pub series_id: Option<String>,
    pub title: String,
    pub synopsis: String,
    pub format: String,
    pub status: String,
    pub visibility: String,
    pub tags: Vec<String>,
    pub content: Value,
    pub likes: BTreeSet<String>,
    pub bookmarks: BTreeSet<String>,
    pub current_revision: u64,
    pub scheduled_publish_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkRevisionRecord {
    pub work_id: String,
    pub revision: u64,
    pub author_id: String,
    pub summary: String,
    pub snapshot: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkReleaseRecord {
    pub id: String,
    pub work_id: String,
    pub author_id: String,
    pub revision: u64,
    pub status: String,
    pub decision_note: Option<String>,
    pub scheduled_at: Option<String>,
    pub published_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalPublicationRecord {
    pub id: String,
    pub work_id: String,
    pub platform: String,
    pub external_url: String,
    pub published_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMemberRecord {
    pub work_id: String,
    pub user_id: String,
    pub role: String,
    pub status: String,
    pub invited_by: String,
    pub invited_at: String,
    pub responded_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamDocumentRecord {
    pub work_id: String,
    pub version: u64,
    pub document: Value,
    pub updated_by: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamActivityRecord {
    pub id: String,
    pub work_id: String,
    pub actor_id: String,
    pub action: String,
    pub detail: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftCollabRoomRecord {
    pub room_id: String,
    pub work_id: String,
    pub owner_id: String,
    pub snapshot: Value,
    pub promoted_revision: Option<u64>,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkCommentRecord {
    pub id: String,
    pub work_id: String,
    pub author_id: String,
    pub text: String,
    pub likes: BTreeSet<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedAssetRecord {
    pub id: String,
    pub author_id: String,
    pub name: String,
    pub category: String,
    pub tags: Vec<String>,
    pub content: Value,
    pub moderation_status: String,
    pub uses_count: u64,
    pub reports_count: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesRecord {
    pub id: String,
    pub author_id: String,
    pub title: String,
    pub synopsis: String,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
pub struct CreatorStudioInner {
    #[serde(default)]
    pub(super) spaces: super::space_booking::Spaces,
    #[serde(default)]
    pub(super) trash: HashMap<String, super::studio_team_trash::TrashedWork>,
    pub works: HashMap<String, WorkRecord>,
    pub revisions: HashMap<String, Vec<WorkRevisionRecord>>,
    pub releases: HashMap<String, Vec<WorkReleaseRecord>>,
    pub external_pubs: HashMap<String, Vec<ExternalPublicationRecord>>,
    pub work_reports: HashMap<String, Vec<Value>>,
    pub team_members: HashMap<String, Vec<TeamMemberRecord>>,
    pub team_docs: HashMap<String, TeamDocumentRecord>,
    pub team_activities: HashMap<String, Vec<TeamActivityRecord>>,
    pub draft_rooms: HashMap<String, DraftCollabRoomRecord>,
    pub comments: HashMap<String, Vec<WorkCommentRecord>>,
    pub assets: HashMap<String, SharedAssetRecord>,
    pub series: HashMap<String, SeriesRecord>,
    pub follows: BTreeSet<(String, String)>,
}

#[derive(Default)]
pub struct CreatorStudioState {
    pub inner: RwLock<CreatorStudioInner>,
}

impl CreatorStudioState {
    pub fn new() -> Self {
        Self::default()
    }
}

pub fn can_view_work(
    guard: &CreatorStudioInner,
    work: &WorkRecord,
    viewer_id: Option<&str>,
) -> bool {
    if work.status == "published" && work.visibility == "public" {
        return true;
    }
    let Some(uid) = viewer_id else {
        return false;
    };
    if work.author_id == uid {
        return true;
    }
    guard.team_members.get(&work.id).is_some_and(|list| {
        list.iter()
            .any(|m| m.user_id == uid && m.status == "accepted")
    })
}

pub fn can_edit_work(guard: &CreatorStudioInner, work: &WorkRecord, actor_id: &str) -> bool {
    if work.author_id == actor_id {
        return true;
    }
    guard.team_members.get(&work.id).is_some_and(|list| {
        list.iter().any(|m| {
            m.user_id == actor_id
                && m.status == "accepted"
                && matches!(m.role.as_str(), "owner" | "editor")
        })
    })
}

pub fn project_work(work: &WorkRecord, viewer_id: Option<&str>) -> Value {
    let liked = viewer_id.is_some_and(|u| work.likes.contains(u));
    let bookmarked = viewer_id.is_some_and(|u| work.bookmarks.contains(u));
    json!({
        "id": work.id,
        "authorId": work.author_id,
        "seriesId": work.series_id,
        "title": work.title,
        "synopsis": work.synopsis,
        "format": work.format,
        "status": work.status,
        "visibility": work.visibility,
        "tags": work.tags,
        "content": work.content,
        "likesCount": work.likes.len(),
        "bookmarksCount": work.bookmarks.len(),
        "likedByMe": liked,
        "bookmarkedByMe": bookmarked,
        "currentRevision": work.current_revision,
        "scheduledPublishAt": work.scheduled_publish_at,
        "createdAt": work.created_at,
        "updatedAt": work.updated_at,
    })
}

use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub fn seeded_challenges() -> Vec<Value> {
    vec![
        json!({
            "key": "weekly-action-cut",
            "title": "주간 액션 콘티 챌린지",
            "theme": "동세와 카메라 앵글",
            "status": "active",
        }),
        json!({
            "key": "calm-everyday-slice",
            "title": "일상 4컷 웹툰 챌린지",
            "theme": "대사 없는 감정 연출",
            "status": "active",
        }),
    ]
}

pub(crate) fn require_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|p| p.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

pub(crate) fn parse_json(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

pub(crate) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

pub(crate) fn record_activity(
    guard: &mut CreatorStudioInner,
    work_id: &str,
    actor: &str,
    action: &str,
    detail: &str,
    now_iso: &str,
) {
    guard
        .team_activities
        .entry(work_id.to_string())
        .or_default()
        .push(TeamActivityRecord {
            id: format!("act_{}", random_uuid_v4()),
            work_id: work_id.to_string(),
            actor_id: actor.to_string(),
            action: action.to_string(),
            detail: detail.to_string(),
            created_at: now_iso.to_string(),
        });
}

impl super::domain_store::DomainState for CreatorStudioState {
    const NAME: &'static str = "creator_studio_store";
    fn snapshot(&self) -> Result<Value, super::domain_store::StoreError> {
        serde_json::to_value(&self.inner).map_err(|_| super::domain_store::StoreError)
    }
    fn restore(&self, value: Value) -> Result<(), super::domain_store::StoreError> {
        *self.inner.write().map_err(|_| super::domain_store::StoreError)? =
            serde_json::from_value(value).map_err(|_| super::domain_store::StoreError)?;
        Ok(())
    }
    fn snapshot_bytes(&self) -> Result<Vec<u8>, super::domain_store::StoreError> {
        serde_json::to_vec(&self.inner).map_err(|_| super::domain_store::StoreError)
    }
    fn restore_bytes(&self, bytes: &[u8]) -> Result<(), super::domain_store::StoreError> {
        *self.inner.write().map_err(|_| super::domain_store::StoreError)? =
            serde_json::from_slice(bytes).map_err(|_| super::domain_store::StoreError)?;
        Ok(())
    }
}
