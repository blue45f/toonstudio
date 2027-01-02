#![forbid(unsafe_code)]
//! 제작 협업(`production-collaboration`, 10개 컨트롤러 · 65개 HTTP 엔드포인트 · 40개 도메인 커맨드)
//! 순수 Rust Core API 라우터 및 권한·경로 경계.

pub mod commands_ops_governance;
pub mod commands_planning_collab;
pub mod commands_workflow_review;
pub mod cover_and_voice;
pub use toonstudio_media_codecs::{cover_jpeg_decoder, cover_png_codec};
pub mod division_os;
pub mod gzip_response;
pub mod integrations_artifacts_oauth;
pub mod integrations_notify_sign_pay;
pub mod ledger;
pub mod organizations;
pub mod project_aggregate;
pub mod projects_and_reviews;
pub mod stage_gates_and_presence;
pub mod web_push_crypto;
pub mod workspaces;
pub mod worldviews_and_library;

mod pg17;
mod pg17_cover_voice;
mod pg17_division_os;
mod pg17_division_os_qa;
mod pg17_integrations_actions;
mod pg17_integrations_artifacts;
mod pg17_integrations_google;
mod pg17_integrations_toss;
mod pg17_orgs_worldviews;
mod pg17_projects_reviews;
mod pg17_workspaces_gates;

#[cfg(test)]
mod payment_authority_tests;
#[cfg(test)]
mod pg17_tests;

pub use ledger::{PresenceRuntime, ProductionCollaborationLedger};

use std::sync::Mutex;

use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::auth_scope::is_org_sso;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

/// `/api/production/*` 중 기존 독립 모듈(`operation-policy`, `organizations/:id/sso`)을
/// 제외한 `production-collaboration` 66개 라우트 영역만 정확히 매칭한다(`//` 병합 포함).
pub fn matches_path(lower_path: &str) -> bool {
    let segs: Vec<&str> = lower_path
        .split('?')
        .next()
        .unwrap_or(lower_path)
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if segs.len() < 2
        || !segs[0].eq_ignore_ascii_case("api")
        || !segs[1].eq_ignore_ascii_case("production")
    {
        return false;
    }
    let collapsed = format!("/{}", segs.join("/")).to_ascii_lowercase();
    let is_org_credit_pool = segs.len() >= 5
        && segs[2].eq_ignore_ascii_case("organizations")
        && segs[4].eq_ignore_ascii_case("credit-pool");
    if collapsed == "/api/production/operation-policy"
        || collapsed.starts_with("/api/production/operation-policy/")
        || is_org_sso(&collapsed)
        || is_org_credit_pool
    {
        return false;
    }
    true
}

/// 원본 경로(`req.path`)에서 `/api/production/` 이후 세그먼트를 대소문자 보존해 분리한다.
pub(crate) fn path_segments(raw_path: &str) -> Vec<&str> {
    let clean = raw_path.split('?').next().unwrap_or(raw_path);
    let trimmed = clean.trim_end_matches('/');
    let rest = if trimmed.len() >= "/api/production".len()
        && trimmed[.."/api/production".len()].eq_ignore_ascii_case("/api/production")
    {
        &trimmed["/api/production".len()..]
    } else {
        return Vec::new();
    };
    rest.trim_start_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect()
}

pub fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled(pg17::PG17_DOMAIN) {
        return pg17::handle(state, presence, req, ctx);
    }
    let segs = path_segments(&req.path);
    if segs.is_empty() {
        return Ok(None);
    }

    // 1) Organizations, Org Worldviews, Shared Library & Team Workspaces (Worker P1)
    if let Some(res) = worldviews_and_library::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = organizations::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = workspaces::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }

    // 2) Stage Gates, Presence, Division OS, Cover & Voice Commentaries (Worker P2)
    if let Some(res) = stage_gates_and_presence::handle(state, ledger, presence, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = division_os::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = cover_and_voice::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }

    // 3) External Integrations (Worker P4 — matched before generic `/projects/:id`)
    if let Some(res) = integrations_notify_sign_pay::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = integrations_artifacts_oauth::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }

    // 4) Projects, Inbox, Public Reviews & 40 Domain Commands (Worker P3)
    if let Some(res) = projects_and_reviews::handle(state, ledger, req, ctx, &segs)? {
        return Ok(Some(res));
    }

    Ok(None)
}
