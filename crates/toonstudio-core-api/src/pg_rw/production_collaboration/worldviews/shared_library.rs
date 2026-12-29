#![forbid(unsafe_code)]
//! 공용 라이브러리 소재 배치(`0140`, 3개 라우트) PG17 직접 저장소.

use std::collections::BTreeMap;

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::production_collaboration::worldviews::commands::{
    SELECT_ACTIVE_USER_SHARE_SQL, SELECT_WORK_OWNER_FOR_SHARE_SQL,
};
use crate::pg_rw::production_collaboration::worldviews::{
    decode_err, map_pg_err, quota_err, trim_bounded, BAD_REQ_MSG, LIMIT_ORG_LIB_ITEMS,
    LIMIT_TEAM_LIB_ITEMS, LOGIN_REQUIRED_MSG, SELECT_WORK_OWNER_SQL, WORLDVIEW_ADVISORY_LOCK_SQL,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const LIMIT_SHARED_LIB_LIST: i64 = 500;

const SELECT_ACTIVE_USER_RO_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;
const SELECT_MEMBER_ORGS_SQL: &str =
    "SELECT organization_id::text, role::text FROM public.production_organization_member WHERE user_id = $1::text";
const SELECT_ORG_LINKS_BY_ORGS_SQL: &str =
    "SELECT organization_id::text, workspace_id::text FROM public.production_organization_link WHERE organization_id = ANY($1::text[])";
const SELECT_ORG_LINKS_BY_WORKSPACE_SQL: &str =
    "SELECT organization_id::text FROM public.production_organization_link WHERE workspace_id = $1::text";
const SELECT_TEAM_ROLE_SQL: &str =
    "SELECT role::text FROM public.production_team_member WHERE workspace_id = $1::text AND user_id = $2::text LIMIT 1";
const LIST_PLACEMENTS_SQL: &str = r#"SELECT id::text, kind::text, title::text, scope::text,
  owner_user_id::text, work_id::text, workspace_id::text, organization_id::text, revision,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.shared_library_placement
WHERE owner_user_id = $1::text
   OR scope = 'market'
   OR ($2::text IS NOT NULL AND work_id = $2::text)
   OR ($3::text IS NOT NULL AND workspace_id = $3::text)
   OR organization_id = ANY($4::text[])
ORDER BY updated_at DESC, id DESC
LIMIT $5::bigint"#;
const LIST_ORG_PLACEMENTS_SQL: &str = r#"SELECT id::text, kind::text, title::text, scope::text,
  owner_user_id::text, work_id::text, workspace_id::text, organization_id::text, revision,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.shared_library_placement
WHERE scope = 'organization'
  AND organization_id = $1::text
ORDER BY updated_at DESC, id DESC
LIMIT $2::bigint"#;
const SELECT_PLACEMENT_LOCK_SQL: &str = r#"SELECT id::text, kind::text, title::text, scope::text,
  owner_user_id::text, work_id::text, workspace_id::text, organization_id::text, revision,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.shared_library_placement
WHERE id = $1::text
FOR UPDATE"#;
const SELECT_PLACEMENT_BY_ID_SQL: &str = r#"SELECT id::text, kind::text, title::text, scope::text,
  owner_user_id::text, work_id::text, workspace_id::text, organization_id::text, revision,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.shared_library_placement
WHERE id = $1::text"#;
const COUNT_TEAM_PLACEMENTS_SQL: &str =
    "SELECT count(*)::bigint FROM public.shared_library_placement WHERE scope = 'team' AND workspace_id = $1::text";
const COUNT_ORG_PLACEMENTS_SQL: &str =
    "SELECT count(*)::bigint FROM public.shared_library_placement WHERE scope = 'organization' AND organization_id = $1::text";
const INSERT_PLACEMENT_SQL: &str = r#"INSERT INTO public.shared_library_placement
  (id, kind, title, scope, owner_user_id, work_id, workspace_id, organization_id)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text)"#;
const UPDATE_PLACEMENT_SQL: &str = r#"UPDATE public.shared_library_placement
SET scope = $2::text, work_id = $3::text, workspace_id = $4::text, organization_id = $5::text,
    revision = revision + 1, updated_at = now()
WHERE id = $1::text"#;
const DELETE_PLACEMENT_SQL: &str = "DELETE FROM public.shared_library_placement WHERE id = $1::text";

#[derive(Debug, Clone)]
pub struct PlacementSpec {
    pub scope: String,
    pub work_id: Option<String>,
    pub workspace_id: Option<String>,
    pub organization_id: Option<String>,
}

#[derive(Debug, Clone)]
pub enum SharedLibraryCommandInput {
    SetScope { item_id: String, placement: PlacementSpec },
    Remove { item_id: String },
}

#[derive(Debug, Clone)]
struct ViewerCtx {
    user_id: String,
    work_id: Option<String>,
    workspace_id: Option<String>,
    team_role: Option<String>,
    org_roles: BTreeMap<String, String>,
    org_linked_workspaces: BTreeMap<String, Vec<String>>,
}

impl ViewerCtx {
    fn to_json(&self) -> Value {
        json!({
            "userId": self.user_id,
            "workId": self.work_id,
            "workspaceId": self.workspace_id,
            "teamRole": self.team_role,
            "organizationRoles": self.org_roles,
            "organizationLinkedWorkspaces": self.org_linked_workspaces,
        })
    }
}

#[derive(Debug, Clone)]
struct PlacementRow {
    id: String,
    kind: String,
    title: String,
    scope: String,
    owner_user_id: String,
    work_id: Option<String>,
    workspace_id: Option<String>,
    organization_id: Option<String>,
    revision: i32,
    updated_at: String,
}

impl PlacementRow {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "kind": self.kind,
            "title": self.title,
            "placement": {
                "scope": self.scope,
                "ownerUserId": self.owner_user_id,
                "workId": self.work_id,
                "workspaceId": self.workspace_id,
                "organizationId": self.organization_id,
            },
            "revision": self.revision,
            "updatedAt": self.updated_at,
        })
    }
}

pub fn shared_library_placement_errors(
    scope: &str,
    owner: &str,
    work_id: Option<&str>,
    workspace_id: Option<&str>,
    organization_id: Option<&str>,
) -> Vec<&'static str> {
    let mut errs = Vec::new();
    if owner.trim().is_empty() {
        errs.push("owner-required");
    }
    match scope {
        "team" => {
            if workspace_id.is_none() { errs.push("workspace-required"); }
            if organization_id.is_some() { errs.push("organization-not-allowed"); }
        }
        "organization" => {
            if organization_id.is_none() { errs.push("organization-required"); }
            if workspace_id.is_some() { errs.push("workspace-not-allowed"); }
        }
        "work" => {
            if work_id.is_none() { errs.push("work-required"); }
            if workspace_id.is_some() { errs.push("workspace-not-allowed"); }
            if organization_id.is_some() { errs.push("organization-not-allowed"); }
        }
        "personal" | "market" => {
            if work_id.is_some() { errs.push("work-not-allowed"); }
            if workspace_id.is_some() { errs.push("workspace-not-allowed"); }
            if organization_id.is_some() { errs.push("organization-not-allowed"); }
        }
        _ => errs.push("invalid-scope"),
    }
    errs
}

fn can_view_placement(item: &PlacementRow, ctx: &ViewerCtx) -> bool {
    if !shared_library_placement_errors(
        &item.scope,
        &item.owner_user_id,
        item.work_id.as_deref(),
        item.workspace_id.as_deref(),
        item.organization_id.as_deref(),
    )
    .is_empty()
    {
        return false;
    }
    match item.scope.as_str() {
        "market" => true,
        "personal" => item.owner_user_id == ctx.user_id,
        "work" => ctx.work_id.is_some() && item.work_id == ctx.work_id,
        "team" => ctx.team_role.is_some() && item.workspace_id == ctx.workspace_id,
        "organization" => item.organization_id.as_deref().is_some_and(|oid| {
            ctx.org_roles.get(oid).is_some_and(|r| r != "guest")
                || (ctx.team_role.as_deref().is_some_and(|r| r != "guest")
                    && ctx.workspace_id.as_deref().is_some_and(|ws| {
                        ctx.org_linked_workspaces
                            .get(oid)
                            .is_some_and(|l| l.iter().any(|w| w == ws))
                    }))
        }),
        _ => false,
    }
}

fn can_publish_scope(scope: &str, ctx: &ViewerCtx, ws: Option<&str>, org: Option<&str>) -> bool {
    match scope {
        "personal" => true,
        "work" => ctx.work_id.is_some(),
        "team" => {
            let target = ws.or(ctx.workspace_id.as_deref());
            target.is_some()
                && target == ctx.workspace_id.as_deref()
                && ctx.team_role.as_deref().is_some_and(|r| r != "guest")
        }
        "organization" => org
            .and_then(|o| ctx.org_roles.get(o))
            .is_some_and(|r| matches!(r.as_str(), "owner" | "admin" | "manager")),
        _ => false,
    }
}

fn can_manage_placement(item: &PlacementRow, ctx: &ViewerCtx) -> bool {
    item.owner_user_id == ctx.user_id
        || (item.scope == "work" && ctx.work_id.is_some() && item.work_id == ctx.work_id)
        || (item.scope == "team"
            && item.workspace_id == ctx.workspace_id
            && matches!(ctx.team_role.as_deref(), Some("owner" | "admin")))
        || (item.scope == "organization"
            && item
                .organization_id
                .as_deref()
                .and_then(|o| ctx.org_roles.get(o))
                .is_some_and(|r| matches!(r.as_str(), "owner" | "admin")))
}

fn scope_rank(scope: &str) -> u8 {
    match scope {
        "organization" => 0,
        "team" => 1,
        "work" => 2,
        "personal" => 3,
        _ => 4,
    }
}

fn placement_from_row(row: &Row) -> Result<PlacementRow, PgRwError> {
    Ok(PlacementRow {
        id: row.try_get(0).map_err(decode_err)?,
        kind: row.try_get(1).map_err(decode_err)?,
        title: row.try_get(2).map_err(decode_err)?,
        scope: row.try_get(3).map_err(decode_err)?,
        owner_user_id: row.try_get(4).map_err(decode_err)?,
        work_id: row.try_get(5).map_err(decode_err)?,
        workspace_id: row.try_get(6).map_err(decode_err)?,
        organization_id: row.try_get(7).map_err(decode_err)?,
        revision: row.try_get(8).map_err(decode_err)?,
        updated_at: row.try_get(9).map_err(decode_err)?,
    })
}

async fn build_viewer_ctx(
    client: &PgRwClient<'_>,
    actor: &str,
    work_id: Option<&str>,
    workspace_id: Option<&str>,
    lock_for_share: bool,
) -> Result<ViewerCtx, PgRwError> {
    let mut org_roles = BTreeMap::new();
    for row in client.query(SELECT_MEMBER_ORGS_SQL, &[&actor]).await.map_err(map_pg_err)? {
        org_roles.insert(row.try_get(0).map_err(decode_err)?, row.try_get(1).map_err(decode_err)?);
    }
    let mut org_linked_workspaces: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let org_ids: Vec<String> = org_roles.keys().cloned().collect();
    if !org_ids.is_empty() {
        for row in client.query(SELECT_ORG_LINKS_BY_ORGS_SQL, &[&org_ids]).await.map_err(map_pg_err)? {
            let oid: String = row.try_get(0).map_err(decode_err)?;
            let wsid: String = row.try_get(1).map_err(decode_err)?;
            let list = org_linked_workspaces.entry(oid).or_default();
            if !list.contains(&wsid) { list.push(wsid); }
        }
    }
    let mut verified_work_id = None;
    let work_owner_sql = if lock_for_share {
        SELECT_WORK_OWNER_FOR_SHARE_SQL
    } else {
        SELECT_WORK_OWNER_SQL
    };
    if let Some(wid) = work_id {
        if let Some(row) = client.query_opt(work_owner_sql, &[&wid]).await.map_err(map_pg_err)? {
            let owner: String = row.try_get(0).map_err(decode_err)?;
            if owner == actor { verified_work_id = Some(wid.to_string()); }
        }
    }
    let mut verified_ws_id = None;
    let mut team_role: Option<String> = None;
    if let Some(wsid) = workspace_id {
        if let Some(row) = client.query_opt(SELECT_TEAM_ROLE_SQL, &[&wsid, &actor]).await.map_err(map_pg_err)? {
            verified_ws_id = Some(wsid.to_string());
            team_role = Some(row.try_get(0).map_err(decode_err)?);
        }
    }
    if team_role.as_deref().is_some_and(|r| r != "guest") {
        if let Some(ref wsid) = verified_ws_id {
            for row in client.query(SELECT_ORG_LINKS_BY_WORKSPACE_SQL, &[wsid]).await.map_err(map_pg_err)? {
                let oid: String = row.try_get(0).map_err(decode_err)?;
                if org_linked_workspaces.contains_key(&oid) { continue; }
                let single = vec![oid.clone()];
                let mut list = Vec::new();
                for lr in client.query(SELECT_ORG_LINKS_BY_ORGS_SQL, &[&single]).await.map_err(map_pg_err)? {
                    let target_ws: String = lr.try_get(1).map_err(decode_err)?;
                    if !list.contains(&target_ws) { list.push(target_ws); }
                }
                org_linked_workspaces.insert(oid, list);
            }
        }
    }
    Ok(ViewerCtx {
        user_id: actor.to_string(),
        work_id: verified_work_id,
        workspace_id: verified_ws_id,
        team_role,
        org_roles,
        org_linked_workspaces,
    })
}

pub fn list_shared_library(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: Option<&str>,
    workspace_id: Option<&str>,
    organization_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let wid = work_id.map(|s| trim_bounded(s, 1, 160)).transpose()?;
    let wsid = workspace_id.map(|s| trim_bounded(s, 1, 160)).transpose()?;
    let oid = organization_id.map(|s| trim_bounded(s, 1, 160)).transpose()?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let ctx = build_viewer_ctx(&client, &actor, wid.as_deref(), wsid.as_deref(), false).await?;
            let rows = if let Some(target_org_id) = oid.as_deref() {
                if !ctx.org_roles.contains_key(target_org_id)
                    && !ctx.org_linked_workspaces.contains_key(target_org_id)
                {
                    return Ok(json!({ "items": [], "context": ctx.to_json() }));
                }
                let org_limit = LIMIT_ORG_LIB_ITEMS as i64;
                let params: [&(dyn ToSql + Sync); 2] = [&target_org_id, &org_limit];
                client.query(LIST_ORG_PLACEMENTS_SQL, &params).await.map_err(map_pg_err)?
            } else {
                let mut org_ids: Vec<String> = ctx.org_roles.keys().cloned().collect();
                for linked_org_id in ctx.org_linked_workspaces.keys() {
                    if !org_ids.contains(linked_org_id) { org_ids.push(linked_org_id.clone()); }
                }
                let params: [&(dyn ToSql + Sync); 5] = [&actor, &ctx.work_id, &ctx.workspace_id, &org_ids, &LIMIT_SHARED_LIB_LIST];
                client.query(LIST_PLACEMENTS_SQL, &params).await.map_err(map_pg_err)?
            };
            let mut items: Vec<PlacementRow> = rows
                .iter()
                .map(placement_from_row)
                .collect::<Result<Vec<_>, PgRwError>>()?
                .into_iter()
                .filter(|item| can_view_placement(item, &ctx))
                .collect();
            items.sort_by(|a, b| scope_rank(&a.scope).cmp(&scope_rank(&b.scope)).then_with(|| a.title.cmp(&b.title)).then_with(|| a.id.cmp(&b.id)));
            Ok(json!({ "items": items.iter().map(PlacementRow::to_json).collect::<Vec<_>>(), "context": ctx.to_json() }))
        })
    })
}

pub fn create_shared_library_placement(
    pool: &PgRwPool,
    actor_id: &str,
    kind: &str,
    title: &str,
    placement: PlacementSpec,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    if !matches!(kind, "asset" | "brush" | "template") {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let clean_kind = kind.to_string();
    let clean_title = trim_bounded(title, 1, 120)?;
    let errs = shared_library_placement_errors(&placement.scope, &actor, placement.work_id.as_deref(), placement.workspace_id.as_deref(), placement.organization_id.as_deref());
    if !errs.is_empty() {
        return Err(PgRwError::Conflict {
            code: Some("invalid_placement".into()),
            message: "배치 정보가 올바르지 않습니다.".into(),
            details: Some(json!({ "errors": errs })),
        });
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(WORLDVIEW_ADVISORY_LOCK_SQL, &[]).await.map_err(map_pg_err)?;
            if tx.query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let client = PgRwClient::Tx(tx);
            let ctx = build_viewer_ctx(&client, &actor, placement.work_id.as_deref(), placement.workspace_id.as_deref(), true).await?;
            if !can_publish_scope(&placement.scope, &ctx, placement.workspace_id.as_deref(), placement.organization_id.as_deref()) {
                return Err(PgRwError::Forbidden("이 스코프에 올릴 권한이 없습니다.".into()));
            }
            match (placement.scope.as_str(), placement.workspace_id.as_deref(), placement.organization_id.as_deref()) {
                ("team", Some(wsid), _) => {
                    let count: i64 = tx.query_one(COUNT_TEAM_PLACEMENTS_SQL, &[&wsid]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                    if count >= LIMIT_TEAM_LIB_ITEMS as i64 { return Err(quota_err("teamItems", count, LIMIT_TEAM_LIB_ITEMS)); }
                }
                ("organization", _, Some(oid)) => {
                    let count: i64 = tx.query_one(COUNT_ORG_PLACEMENTS_SQL, &[&oid]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                    if count >= LIMIT_ORG_LIB_ITEMS as i64 { return Err(quota_err("organizationItems", count, LIMIT_ORG_LIB_ITEMS)); }
                }
                _ => {}
            }
            let id = random_uuid_v4();
            let params: [&(dyn ToSql + Sync); 8] = [
                &id, &clean_kind, &clean_title, &placement.scope, &actor,
                &placement.work_id, &placement.workspace_id, &placement.organization_id,
            ];
            tx.execute(INSERT_PLACEMENT_SQL, &params).await.map_err(map_pg_err)?;
            let row = tx.query_one(SELECT_PLACEMENT_BY_ID_SQL, &[&id]).await.map_err(map_pg_err)?;
            Ok(placement_from_row(&row)?.to_json())
        })
    })
}

pub fn run_shared_library_command(
    pool: &PgRwPool,
    actor_id: &str,
    input: SharedLibraryCommandInput,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(WORLDVIEW_ADVISORY_LOCK_SQL, &[]).await.map_err(map_pg_err)?;
            if tx.query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let item_id = match &input {
                SharedLibraryCommandInput::SetScope { item_id, .. }
                | SharedLibraryCommandInput::Remove { item_id } => trim_bounded(item_id, 1, 160)?,
            };
            let row = tx.query_opt(SELECT_PLACEMENT_LOCK_SQL, &[&item_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound("소재를 찾을 수 없습니다.".into()))?;
            let item = placement_from_row(&row)?;
            let client = PgRwClient::Tx(tx);
            let ctx = build_viewer_ctx(&client, &actor, item.work_id.as_deref(), item.workspace_id.as_deref(), true).await?;
            if !can_manage_placement(&item, &ctx) {
                return Err(PgRwError::Forbidden("이 소재를 관리할 권한이 없습니다.".into()));
            }
            match input {
                SharedLibraryCommandInput::Remove { .. } => {
                    tx.execute(DELETE_PLACEMENT_SQL, &[&item_id]).await.map_err(map_pg_err)?;
                    Ok(json!({ "removed": true }))
                }
                SharedLibraryCommandInput::SetScope { placement, .. } => {
                    let errs = shared_library_placement_errors(&placement.scope, &item.owner_user_id, placement.work_id.as_deref(), placement.workspace_id.as_deref(), placement.organization_id.as_deref());
                    if !errs.is_empty() {
                        return Err(PgRwError::Conflict {
                            code: Some("invalid_placement".into()),
                            message: "배치 정보가 올바르지 않습니다.".into(),
                            details: Some(json!({ "errors": errs })),
                        });
                    }
                    let target_ctx = build_viewer_ctx(&client, &actor, placement.work_id.as_deref(), placement.workspace_id.as_deref(), true).await?;
                    if !can_publish_scope(&placement.scope, &target_ctx, placement.workspace_id.as_deref(), placement.organization_id.as_deref()) {
                        return Err(PgRwError::Forbidden("이 스코프로 옮길 권한이 없습니다.".into()));
                    }
                    match (placement.scope.as_str(), placement.workspace_id.as_deref(), placement.organization_id.as_deref()) {
                        ("team", Some(wsid), _)
                            if item.scope != "team" || item.workspace_id.as_deref() != Some(wsid) =>
                        {
                            let count: i64 = tx.query_one(COUNT_TEAM_PLACEMENTS_SQL, &[&wsid]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                            if count >= LIMIT_TEAM_LIB_ITEMS as i64 {
                                return Err(quota_err("teamItems", count, LIMIT_TEAM_LIB_ITEMS));
                            }
                        }
                        ("organization", _, Some(oid))
                            if item.scope != "organization" || item.organization_id.as_deref() != Some(oid) =>
                        {
                            let count: i64 = tx.query_one(COUNT_ORG_PLACEMENTS_SQL, &[&oid]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                            if count >= LIMIT_ORG_LIB_ITEMS as i64 {
                                return Err(quota_err("organizationItems", count, LIMIT_ORG_LIB_ITEMS));
                            }
                        }
                        _ => {}
                    }
                    let params: [&(dyn ToSql + Sync); 5] = [&item_id, &placement.scope, &placement.work_id, &placement.workspace_id, &placement.organization_id];
                    tx.execute(UPDATE_PLACEMENT_SQL, &params).await.map_err(map_pg_err)?;
                    let updated = tx.query_one(SELECT_PLACEMENT_BY_ID_SQL, &[&item_id]).await.map_err(map_pg_err)?;
                    Ok(json!({ "item": placement_from_row(&updated)?.to_json() }))
                }
            }
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::production_collaboration::worldviews::assert_sequential_placeholders;

    const READ_ONLY_SQL: &[&str] = &[
        SELECT_ACTIVE_USER_RO_SQL, SELECT_MEMBER_ORGS_SQL, SELECT_ORG_LINKS_BY_ORGS_SQL,
        SELECT_ORG_LINKS_BY_WORKSPACE_SQL, SELECT_TEAM_ROLE_SQL, LIST_PLACEMENTS_SQL,
        LIST_ORG_PLACEMENTS_SQL, SELECT_PLACEMENT_BY_ID_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        SELECT_PLACEMENT_LOCK_SQL, COUNT_TEAM_PLACEMENTS_SQL, COUNT_ORG_PLACEMENTS_SQL,
        INSERT_PLACEMENT_SQL, UPDATE_PLACEMENT_SQL, DELETE_PLACEMENT_SQL,
    ];

    #[test]
    fn shared_library_sql_hygiene_and_placement_validation() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
            let lower = sql.to_ascii_lowercase();
            assert!(!lower.contains("password") && !lower.contains("email") && !lower.contains("token"));
        }
        assert!(shared_library_placement_errors("team", "u1", None, None, None).contains(&"workspace-required"));
        assert!(shared_library_placement_errors("organization", "u1", None, Some("ws"), Some("org")).contains(&"workspace-not-allowed"));
        assert!(shared_library_placement_errors("personal", "u1", None, None, None).is_empty());
    }
}
