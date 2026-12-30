#![forbid(unsafe_code)]
//! PG17 직접 연동: 조직(6개) · 조직 세계관(5개) · 공용 라이브러리(3개) = 14개 라우트.

use serde::Deserialize;
use serde_json::Value;

use crate::crypto::parse_iso8601_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::organizations::{
    self as pg_orgs,
    commands::{execute_organization_command, OrganizationCommand},
};
use crate::pg_rw::production_collaboration::worldviews::{
    self as pg_worldviews,
    commands::{create_worldview as pg_create_worldview, run_worldview_command},
    shared_library::{
        self as pg_lib, PlacementSpec, SharedLibraryCommandInput,
    },
    WorldviewCommandInput,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger::now_ms;
use super::organizations::{trim_bounded, validate_invite_token};
use super::pg17::{
    map_pg_rw_err, parse_strict_json_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool,
};

const BAD_REQ_ORG: &str = "요청 형식이 올바르지 않아요.";
const BAD_REQ_WV: &str = "요청 형식이 올바르지 않습니다.";

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.is_empty() {
        return Ok(None);
    }

    // 공용 라이브러리 (3개 라우트)
    if segs[0].eq_ignore_ascii_case("shared-library") {
        return match (&req.method, segs.len()) {
            (HttpMethod::Get | HttpMethod::Head, 1) => {
                list_shared_library(state, req, ctx).map(Some)
            }
            (HttpMethod::Post, 1) => create_shared_library(state, req, ctx).map(Some),
            (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("commands") => {
                command_shared_library(state, req, ctx).map(Some)
            }
            _ => Ok(None),
        };
    }

    if segs.len() == 3 && segs[0].eq_ignore_ascii_case("works")
        && segs[2].eq_ignore_ascii_case("worldviews")
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
    {
        let pool = require_pg_pool(state)?;
        let actor = require_actor_id(ctx, "로그인이 필요합니다.")?;
        let work = require_id_pg(segs[1], "workId")?;
        let payload = pg_worldviews::list_worldviews_by_work(pool, &actor, &work).map_err(map_pg_rw_err)?;
        return Ok(Some(private_no_store_json(200, &payload)));
    }

    if !segs[0].eq_ignore_ascii_case("organizations") {
        return Ok(None);
    }

    // 조직 세계관 (5개 라우트)
    if segs.len() >= 3 && segs[2].eq_ignore_ascii_case("worldviews") {
        return match (&req.method, segs.len()) {
            (HttpMethod::Get | HttpMethod::Head, 3) => {
                list_worldviews(state, ctx, segs[1]).map(Some)
            }
            (HttpMethod::Post, 3) => create_worldview(state, req, ctx, segs[1]).map(Some),
            (HttpMethod::Get | HttpMethod::Head, 4) => {
                worldview_detail(state, ctx, segs[1], segs[3]).map(Some)
            }
            (HttpMethod::Post, 5) if segs[4].eq_ignore_ascii_case("commands") => {
                worldview_command(state, req, ctx, segs[1], segs[3]).map(Some)
            }
            (HttpMethod::Get | HttpMethod::Head, 5) if segs[4].eq_ignore_ascii_case("changes") => {
                worldview_changes(state, req, ctx, segs[1], segs[3]).map(Some)
            }
            _ => Ok(None),
        };
    }

    // 조직 (6개 라우트)
    match (&req.method, segs.len()) {
        (HttpMethod::Get | HttpMethod::Head, 1) => list_orgs(state, ctx).map(Some),
        (HttpMethod::Post, 1) => create_org(state, req, ctx).map(Some),
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("preview-invite") => {
            preview_invite(state, req, ctx).map(Some)
        }
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("accept-invite") => {
            accept_invite(state, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, 2) => org_detail(state, ctx, segs[1]).map(Some),
        (HttpMethod::Post, 3) if segs[2].eq_ignore_ascii_case("commands") => {
            org_command(state, req, ctx, segs[1]).map(Some)
        }
        _ => Ok(None),
    }
}

// ── 조직 DTO & 핸들러 ───────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateOrgBody {
    mutation_id: String,
    name: String,
    kind: String,
    #[serde(default)]
    description: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PreviewInviteBody {
    token: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct AcceptInviteBody {
    mutation_id: String,
    token: String,
}

fn list_orgs(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let payload = pg_orgs::list_organizations(pool, &actor_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn create_org(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: CreateOrgBody = parse_strict_json_pg(req, BAD_REQ_ORG)?;
    let payload = pg_orgs::create_organization(
        pool,
        &actor_id,
        &body.name,
        &body.kind,
        &body.description,
        &body.mutation_id,
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn preview_invite(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: PreviewInviteBody = parse_strict_json_pg(req, BAD_REQ_ORG)?;
    let token = validate_invite_token(&body.token, BAD_REQ_ORG).map_err(private_no_store_err)?;
    let payload =
        pg_orgs::preview_organization_invite(pool, &actor_id, &token).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn accept_invite(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let body: AcceptInviteBody = parse_strict_json_pg(req, BAD_REQ_ORG)?;
    let token = validate_invite_token(&body.token, BAD_REQ_ORG).map_err(private_no_store_err)?;
    let payload = pg_orgs::accept_organization_invite(pool, &actor_id, &token, &body.mutation_id)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn org_detail(
    state: &CoreState,
    ctx: &RequestContext,
    raw_org_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let payload = pg_orgs::detail_organization(pool, &actor_id, &org_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn org_command(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    // 본문 파싱 전에 멤버십을 선확인해 비인가 요청이 본문 오류로 새지 않도록 한다.
    let _ = pg_orgs::detail_organization(pool, &actor_id, &org_id).map_err(map_pg_rw_err)?;
    let cmd: OrganizationCommand = parse_strict_json_pg(req, BAD_REQ_ORG)?;
    let payload = execute_organization_command(pool, &actor_id, &org_id, cmd, now_ms())
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

// ── 조직 세계관 DTO & 핸들러 ────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateWorldviewBody {
    mutation_id: String,
    title: String,
    #[serde(default)]
    summary: String,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum WvCmdDto {
    #[serde(rename_all = "camelCase")]
    UpdateWorldview {
        mutation_id: String,
        expected_revision: i64,
        title: String,
        #[serde(default)]
        summary: String,
    },
    #[serde(rename_all = "camelCase")]
    AddCharacter {
        mutation_id: String,
        expected_revision: i64,
        name: String,
        #[serde(default)]
        role_title: String,
        #[serde(default)]
        faction: String,
        #[serde(default)]
        description: String,
    },
    #[serde(rename_all = "camelCase")]
    UpdateCharacter {
        mutation_id: String,
        expected_revision: i64,
        character_id: String,
        name: String,
        #[serde(default)]
        role_title: String,
        #[serde(default)]
        faction: String,
        #[serde(default)]
        description: String,
    },
    #[serde(rename_all = "camelCase")]
    RemoveCharacter {
        mutation_id: String,
        expected_revision: i64,
        character_id: String,
    },
    #[serde(rename_all = "camelCase")]
    LinkWork {
        mutation_id: String,
        expected_revision: i64,
        work_id: String,
        permission: String,
    },
    #[serde(rename_all = "camelCase")]
    UnlinkWork {
        mutation_id: String,
        expected_revision: i64,
        work_id: String,
    },
    #[serde(rename_all = "camelCase")]
    SetWorkPermission {
        mutation_id: String,
        expected_revision: i64,
        work_id: String,
        permission: String,
    },
    #[serde(rename_all = "camelCase")]
    ApproveChange {
        mutation_id: String,
        expected_revision: i64,
        change_id: String,
    },
}

fn rev_i32(rev: i64) -> Result<i32, ApiError> {
    if !(0..=super::organizations::MAX_REVISION).contains(&rev) {
        return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WV)));
    }
    i32::try_from(rev).map_err(|_| private_no_store_err(ApiError::bad_request(BAD_REQ_WV)))
}

fn map_wv_cmd(dto: WvCmdDto) -> Result<WorldviewCommandInput, ApiError> {
    Ok(match dto {
        WvCmdDto::UpdateWorldview {
            mutation_id,
            expected_revision,
            title,
            summary,
        } => WorldviewCommandInput::UpdateWorldview {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            title,
            summary,
        },
        WvCmdDto::AddCharacter {
            mutation_id,
            expected_revision,
            name,
            role_title,
            faction,
            description,
        } => WorldviewCommandInput::AddCharacter {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            name,
            role_title,
            faction,
            description,
        },
        WvCmdDto::UpdateCharacter {
            mutation_id,
            expected_revision,
            character_id,
            name,
            role_title,
            faction,
            description,
        } => WorldviewCommandInput::UpdateCharacter {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            character_id,
            name,
            role_title,
            faction,
            description,
        },
        WvCmdDto::RemoveCharacter {
            mutation_id,
            expected_revision,
            character_id,
        } => WorldviewCommandInput::RemoveCharacter {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            character_id,
        },
        WvCmdDto::LinkWork {
            mutation_id,
            expected_revision,
            work_id,
            permission,
        } => WorldviewCommandInput::LinkWork {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            work_id,
            permission,
        },
        WvCmdDto::UnlinkWork {
            mutation_id,
            expected_revision,
            work_id,
        } => WorldviewCommandInput::UnlinkWork {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            work_id,
        },
        WvCmdDto::SetWorkPermission {
            mutation_id,
            expected_revision,
            work_id,
            permission,
        } => WorldviewCommandInput::SetWorkPermission {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            work_id,
            permission,
        },
        WvCmdDto::ApproveChange {
            mutation_id,
            expected_revision,
            change_id,
        } => WorldviewCommandInput::ApproveChange {
            mutation_id,
            expected_revision: rev_i32(expected_revision)?,
            change_id,
        },
    })
}

fn list_worldviews(
    state: &CoreState,
    ctx: &RequestContext,
    raw_org_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let payload = pg_worldviews::list_worldviews(pool, &actor_id, &org_id).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn create_worldview(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let org_detail =
        pg_orgs::detail_organization(pool, &actor_id, &org_id).map_err(map_pg_rw_err)?;
    let my_role = org_detail
        .pointer("/organization/role")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !matches!(my_role, "owner" | "admin" | "manager") {
        return Err(private_no_store_err(ApiError::forbidden(
            "세계관을 만들 권한이 없습니다.",
        )));
    }
    let body: CreateWorldviewBody = parse_strict_json_pg(req, BAD_REQ_WV)?;
    let payload = pg_create_worldview(
        pool,
        &actor_id,
        &org_id,
        &body.mutation_id,
        &body.title,
        &body.summary,
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn worldview_detail(
    state: &CoreState,
    ctx: &RequestContext,
    raw_org_id: &str,
    raw_wv_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let wv_id = require_id_pg(raw_wv_id, "worldviewId")?;
    let payload = pg_worldviews::get_worldview_detail(pool, &actor_id, &org_id, &wv_id)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn worldview_changes(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org_id: &str,
    raw_wv_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let wv_id = require_id_pg(raw_wv_id, "worldviewId")?;
    if req.query.keys().any(|k| k != "since") {
        return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WV)));
    }
    let since_iso = match req.query_first("since") {
        Some(raw) => {
            if parse_iso8601_ms(raw).is_none() {
                return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WV)));
            }
            Some(raw)
        }
        None => None,
    };
    let payload = pg_worldviews::list_worldview_changes(pool, &actor_id, &org_id, &wv_id, since_iso)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn worldview_command(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org_id: &str,
    raw_wv_id: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let org_id = require_id_pg(raw_org_id, "organizationId")?;
    let wv_id = require_id_pg(raw_wv_id, "worldviewId")?;
    // 본문 파싱 전에 접근·편집 권한을 선확인한다.
    let detail = pg_worldviews::get_worldview_detail(pool, &actor_id, &org_id, &wv_id)
        .map_err(map_pg_rw_err)?;
    let my_perm = detail.get("myPermission").and_then(Value::as_str).unwrap_or("");
    if !matches!(my_perm, "edit" | "approve") {
        return Err(private_no_store_err(ApiError::forbidden(
            "세계관 권한이 부족합니다.",
        )));
    }
    let raw_cmd: WvCmdDto = parse_strict_json_pg(req, BAD_REQ_WV)?;
    let cmd = map_wv_cmd(raw_cmd)?;
    let payload = run_worldview_command(pool, &actor_id, &org_id, &wv_id, cmd)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

// ── 공용 라이브러리 DTO & 핸들러 ────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PlacementDto {
    scope: String,
    #[serde(default)]
    work_id: Option<String>,
    #[serde(default)]
    workspace_id: Option<String>,
    #[serde(default)]
    organization_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateLibBody {
    kind: String,
    title: String,
    placement: PlacementDto,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum SharedLibCmdDto {
    #[serde(rename_all = "camelCase")]
    SetScope {
        item_id: String,
        placement: PlacementDto,
    },
    #[serde(rename_all = "camelCase")]
    Remove {
        item_id: String,
    },
}

fn to_placement(dto: PlacementDto) -> Result<PlacementSpec, ApiError> {
    if !matches!(
        dto.scope.as_str(),
        "personal" | "work" | "team" | "organization" | "market"
    ) {
        return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WV)));
    }
    let norm = |opt: Option<String>| -> Result<Option<String>, ApiError> {
        opt.map(|s| trim_bounded(&s, 1, 160, BAD_REQ_WV).map_err(private_no_store_err))
            .transpose()
    };
    Ok(PlacementSpec {
        scope: dto.scope,
        work_id: norm(dto.work_id)?,
        workspace_id: norm(dto.workspace_id)?,
        organization_id: norm(dto.organization_id)?,
    })
}

fn list_shared_library(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    if req.query.keys().any(|k| k != "workId" && k != "workspaceId" && k != "organizationId") {
        return Err(private_no_store_err(ApiError::bad_request(BAD_REQ_WV)));
    }
    let work_id = req
        .query_first("workId")
        .map(|s| trim_bounded(s, 1, 160, BAD_REQ_WV).map_err(private_no_store_err))
        .transpose()?;
    let workspace_id = req
        .query_first("workspaceId")
        .map(|s| trim_bounded(s, 1, 160, BAD_REQ_WV).map_err(private_no_store_err))
        .transpose()?;
    let organization_id = req
        .query_first("organizationId")
        .map(|s| trim_bounded(s, 1, 160, BAD_REQ_WV).map_err(private_no_store_err))
        .transpose()?;
    let payload = pg_lib::list_shared_library(
        pool,
        &actor_id,
        work_id.as_deref(),
        workspace_id.as_deref(),
        organization_id.as_deref(),
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &payload))
}

fn create_shared_library(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let body: CreateLibBody = parse_strict_json_pg(req, BAD_REQ_WV)?;
    let placement = to_placement(body.placement)?;
    let payload = pg_lib::create_shared_library_placement(
        pool,
        &actor_id,
        &body.kind,
        &body.title,
        placement,
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn command_shared_library(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요합니다.")?;
    let raw: SharedLibCmdDto = parse_strict_json_pg(req, BAD_REQ_WV)?;
    let input = match raw {
        SharedLibCmdDto::SetScope { item_id, placement } => SharedLibraryCommandInput::SetScope {
            item_id,
            placement: to_placement(placement)?,
        },
        SharedLibCmdDto::Remove { item_id } => SharedLibraryCommandInput::Remove { item_id },
    };
    let payload =
        pg_lib::run_shared_library_command(pool, &actor_id, input).map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(201, &payload))
}
