//! Trash is a partition of the creator journal, not a second store. Moving a
//! work detaches its dependent records in the same transaction so even paths
//! keyed by comment, invitation or draft room cannot keep editing it.
use super::creator_studio_store::{
    no_store_json, CreatorStudioInner, DraftCollabRoomRecord, ExternalPublicationRecord,
    TeamActivityRecord, TeamDocumentRecord, TeamMemberRecord, WorkCommentRecord, WorkRecord,
    WorkReleaseRecord, WorkRevisionRecord,
};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

const DAY: u64 = 86_400_000;
const RETENTION: u64 = 30 * DAY;
pub(super) const PURGE: &str = "/api/admin/trash/purge-expired";

#[derive(Serialize, Deserialize)]
pub struct TrashedWork {
    work: WorkRecord,
    deleted_ms: u64,
    revisions: Option<Vec<WorkRevisionRecord>>,
    releases: Option<Vec<WorkReleaseRecord>>,
    external_pubs: Option<Vec<ExternalPublicationRecord>>,
    reports: Option<Vec<Value>>,
    members: Option<Vec<TeamMemberRecord>>,
    doc: Option<TeamDocumentRecord>,
    activities: Option<Vec<TeamActivityRecord>>,
    rooms: HashMap<String, DraftCollabRoomRecord>,
    comments: Option<Vec<WorkCommentRecord>>,
}
impl TrashedWork {
    fn take(state: &mut CreatorStudioInner, id: &str, now: u64) -> Result<Self, ApiError> {
        let mut work = state.works.remove(id).ok_or_else(missing)?;
        work.updated_at = format_iso8601_utc(now);
        let rooms = state
            .draft_rooms
            .extract_if(|_, room| room.work_id == id)
            .collect();
        Ok(Self {
            work,
            deleted_ms: now,
            rooms,
            revisions: state.revisions.remove(id),
            releases: state.releases.remove(id),
            external_pubs: state.external_pubs.remove(id),
            reports: state.work_reports.remove(id),
            members: state.team_members.remove(id),
            doc: state.team_docs.remove(id),
            activities: state.team_activities.remove(id),
            comments: state.comments.remove(id),
        })
    }
    fn item(&self, now: u64) -> Value {
        let purge = self.deleted_ms.saturating_add(RETENTION);
        json!({
            "workId": self.work.id,
            "title": self.work.title,
            "deletedBy": self.work.author_id,
            "deletedAt": format_iso8601_utc(self.deleted_ms),
            "purgeAt": format_iso8601_utc(purge),
            "daysLeft": purge.saturating_sub(now).div_ceil(DAY)
        })
    }
    fn restore(mut self, state: &mut CreatorStudioInner, now: u64) -> Value {
        fn put<T>(map: &mut HashMap<String, T>, id: &str, item: Option<T>) {
            if let Some(v) = item {
                map.insert(id.to_owned(), v);
            }
        }
        let id = &self.work.id;
        put(&mut state.revisions, id, self.revisions);
        put(&mut state.releases, id, self.releases);
        put(&mut state.external_pubs, id, self.external_pubs);
        put(&mut state.work_reports, id, self.reports);
        put(&mut state.team_members, id, self.members);
        put(&mut state.team_docs, id, self.doc);
        put(&mut state.team_activities, id, self.activities);
        put(&mut state.comments, id, self.comments);
        state.draft_rooms.extend(self.rooms);
        self.work.updated_at = format_iso8601_utc(now);
        let result = json!({"workId":id,"title":self.work.title,"restored":true});
        state.works.insert(id.clone(), self.work);
        result
    }
}
fn missing() -> ApiError {
    ApiError::not_found("작품을 찾을 수 없습니다.")
}
fn conflict(message: &str) -> ApiError {
    ApiError::new(409, json!({"message":message}))
}
fn purge(state: &mut CreatorStudioInner, now: u64) -> Value {
    let mut expired: Vec<_> = state
        .trash
        .iter()
        .filter(|(_, t)| now.saturating_sub(t.deleted_ms) >= RETENTION)
        .map(|(id, t)| (t.deleted_ms, id.clone()))
        .collect();
    expired.sort_unstable_by(|a, b| b.cmp(a));
    let mut purged = vec![];
    let mut failed = vec![];
    for (_, id) in expired {
        // Native works have only journal-owned generated state. Source uploads
        // and shared assets have separate lifetimes and must not be removed.
        if !state.works.contains_key(&id) && state.trash.remove(&id).is_some() {
            purged.push(id);
        } else {
            failed.push(id);
        }
    }
    json!({"purgedCount":purged.len(),"purgedWorkIds":purged,"failedWorkIds":failed})
}
fn change(
    state: &mut CreatorStudioInner,
    uid: &str,
    id: &str,
    action: &str,
    now: u64,
) -> Result<Value, ApiError> {
    let id = id.trim();
    if id.is_empty() || id.encode_utf16().count() > 160 {
        return Err(ApiError::bad_request("작품 ID를 확인해 주세요."));
    }
    let trashed = state.trash.get(id);
    let work = trashed
        .map(|t| &t.work)
        .or_else(|| state.works.get(id))
        .ok_or_else(missing)?;
    if work.author_id != uid {
        return Err(ApiError::forbidden(
            "본인의 작품만 휴지통으로 관리할 수 있어요.",
        ));
    }
    if action == "trash" {
        if trashed.is_some() {
            return Err(conflict("이미 휴지통에 있는 작품이에요."));
        }
        let entry = TrashedWork::take(state, id, now)?;
        let result = entry.item(now);
        state.trash.insert(id.to_owned(), entry);
        return Ok(result);
    }
    if state.works.contains_key(id) {
        return Err(conflict(if action == "restore" {
            "휴지통에 없는 작품은 복원할 수 없어요."
        } else {
            "휴지통에 있는 작품만 완전히 삭제할 수 있어요. 먼저 휴지통으로 옮겨주세요."
        }));
    }
    let entry = state.trash.remove(id).ok_or_else(missing)?;
    if action == "restore" {
        return Ok(entry.restore(state, now));
    }
    Ok(json!({"workId":id,"deleted":true}))
}
pub(super) fn matches_path(path: &str) -> bool {
    if path == "/api/creator/trash" || path == PURGE {
        return true;
    }
    path.strip_prefix("/api/creator/works/")
        .and_then(|p| p.split_once('/'))
        .is_some_and(|(id, action)| !id.is_empty() && matches!(action, "trash" | "restore" | "permanent"))
}

fn pg17_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), "private, no-store".into()));
    err
}

fn map_pg17_error(err: crate::pg_rw::PgRwError) -> ApiError {
    use crate::pg_rw::PgRwError;
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => {
            if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
                conflict(&message)
            }
        }
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "message": m })),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503("studio-team-trash")
        }
    };
    pg17_no_store_err(mapped)
}

fn cleanup_and_delete_pg17(
    core: &super::CoreState,
    pool: &crate::pg_rw::PgRwPool,
    actor_id: &str,
    work_id: &str,
    allow_admin: bool,
) -> Result<Value, ApiError> {
    use crate::pg_rw::studio_team_trash as pg_tt;
    use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;

    let refs = pg_tt::list_derived_export_refs(pool, actor_id, work_id, allow_admin)
        .map_err(map_pg17_error)?;
    if !refs.is_empty() {
        let backend = CaptureStorageBackend::from_env().ok_or_else(|| {
            pg17_no_store_err(database_unavailable_503("studio-team-trash.storage"))
        })?;
        for item in refs {
            let ref_id = item["referenceId"].as_str().unwrap_or("");
            let began = pg_tt::begin_object_deletion(pool, actor_id, work_id, ref_id, allow_admin)
                .map_err(map_pg17_error)?;
            if began["remoteDeleteRequired"].as_bool() == Some(true) {
                let delete_token = began["deleteToken"].as_str().unwrap_or("");
                let obj_ref = json!({
                    "contractVersion": item["contractVersion"],
                    "providerId": item["providerId"],
                    "purpose": item["purpose"],
                    "digest": item["digest"],
                    "objectPath": item["objectPath"],
                    "byteLength": item["byteLength"],
                    "contentType": item["contentType"],
                });
                backend.delete_object(core, &obj_ref).map_err(pg17_no_store_err)?;
                pg_tt::complete_object_deletion(pool, work_id, ref_id, delete_token)
                    .map_err(map_pg17_error)?;
            }
        }
    }
    pg_tt::delete_trashed_work_permanently(pool, actor_id, work_id, allow_admin)
        .map_err(map_pg17_error)
}

pub(super) fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    core: &super::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if core.config.is_pg17_domain_enabled("studio-team-trash") {
        let Some(pool) = core.pg_rw.as_deref() else {
            return Err(pg17_no_store_err(database_unavailable_503(
                "studio-team-trash",
            )));
        };
        return handle_pg17(req, ctx, core, pool);
    }
    core.journal.run(
        core,
        core.creator_studio.as_ref(),
        req.method.is_read_only(),
        || handle(req, ctx, core),
    )
}

fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    core: &super::CoreState,
    pool: &crate::pg_rw::PgRwPool,
) -> Result<Option<HttpResponse>, ApiError> {
    use crate::pg_rw::studio_team_trash as pg_tt;
    use HttpMethod::{Delete, Get, Head, Post};
    let path = req.normalized_lower_path.as_str();
    let (action, id) = match (&req.method, path) {
        (Get | Head, "/api/creator/trash") => ("list", ""),
        (Post, PURGE) => ("purge", ""),
        _ => {
            let Some((id, action)) = path
                .strip_prefix("/api/creator/works/")
                .and_then(|p| p.split_once('/'))
            else {
                return Ok(None);
            };
            if !matches!(
                (&req.method, action),
                (Post, "trash" | "restore") | (Delete, "permanent")
            ) {
                return Ok(None);
            }
            (action, id)
        }
    };
    let uid = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|s| !s.trim().is_empty() && !s.contains('\0'))
        .ok_or_else(|| pg17_no_store_err(ApiError::forbidden("로그인이 필요해요.")))?;
    let body = match action {
        "list" => pg_tt::list_trash(pool, uid, unix_timestamp_ms() as i64).map_err(map_pg17_error)?,
        "trash" => pg_tt::trash_work(pool, uid, id).map_err(map_pg17_error)?,
        "restore" => pg_tt::restore_work(pool, uid, id).map_err(map_pg17_error)?,
        "permanent" => cleanup_and_delete_pg17(core, pool, uid, id, false)?,
        "purge" => {
            let expired = pg_tt::list_expired_trash_ids(pool, uid).map_err(map_pg17_error)?;
            let mut purged = Vec::new();
            let mut failed = Vec::new();
            for work_id in expired {
                match cleanup_and_delete_pg17(core, pool, uid, &work_id, true) {
                    Ok(_) => purged.push(work_id),
                    Err(_) => failed.push(work_id),
                }
            }
            json!({
                "purgedCount": purged.len(),
                "purgedWorkIds": purged,
                "failedWorkIds": failed,
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &body,
    )))
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    core: &super::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Delete, Get, Head, Post};
    let path = req.normalized_lower_path.as_str();
    let (action, id) = match (&req.method, path) {
        (Get | Head, "/api/creator/trash") => ("list", ""),
        (Post, PURGE) => ("purge", ""),
        _ => {
            let Some((id, action)) = path
                .strip_prefix("/api/creator/works/")
                .and_then(|p| p.split_once('/'))
            else {
                return Ok(None);
            };
            if !matches!(
                (&req.method, action),
                (Post, "trash" | "restore") | (Delete, "permanent")
            ) {
                return Ok(None);
            }
            (action, id)
        }
    };
    let unavailable = || database_unavailable_503("creator_studio_store");
    if !core.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = core
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if action == "purge" && actor.role != "admin" {
        return Err(ApiError::forbidden("접근 권한이 없어요."));
    }
    let uid = &actor.id;
    let state = &core.creator_studio;
    let now = unix_timestamp_ms();
    let body = if action == "list" {
        let guard = state.inner.read().map_err(|_| unavailable())?;
        let mut entries: Vec<_> = guard
            .trash
            .values()
            .filter(|t| t.work.author_id == *uid)
            .collect();
        entries.sort_unstable_by_key(|t| std::cmp::Reverse((t.deleted_ms, &t.work.id)));
        let items: Vec<_> = entries.iter().map(|t| t.item(now)).collect();
        json!({"items":items,"retentionDays":30})
    } else {
        let mut guard = state.inner.write().map_err(|_| unavailable())?;
        if action == "purge" {
            purge(&mut guard, now)
        } else {
            change(&mut guard, uid, id, action, now)?
        }
    };
    Ok(Some(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &body,
    )))
}
