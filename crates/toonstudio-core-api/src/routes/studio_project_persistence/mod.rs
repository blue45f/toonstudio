#![forbid(unsafe_code)]
//! 프로젝트 기획·생성 문서 및 멤버 공유 권한 원장(`/api/studio/projects/*`, `/api/studio/shared-projects`, 16개 라우트).

mod creation_docs;
mod documents;
mod documents_story;
mod handlers;
mod ledger;
mod pg17;

#[cfg(test)]
mod pg17_tests;
#[cfg(test)]
mod tests;

pub use ledger::{
    StudioProjectDocRecord, StudioProjectMemberRecord, StudioProjectPersistenceLedger,
};

pub(super) const PG17_DOMAIN: &str = "studio-project-persistence";

use std::sync::Mutex;

use super::CoreState;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use documents::DocumentKind;

#[derive(Debug, Clone, PartialEq, Eq)]
enum RouteAction<'a> {
    SharedProjects,
    GetDocument {
        project_id: &'a str,
        kind: DocumentKind,
    },
    SaveDocument {
        project_id: &'a str,
        kind: DocumentKind,
    },
    GetAccess {
        project_id: &'a str,
    },
    ListMembers {
        project_id: &'a str,
    },
    SaveMember {
        project_id: &'a str,
        member_id: &'a str,
    },
    RevokeMember {
        project_id: &'a str,
        member_id: &'a str,
    },
    RespondMemberInvite {
        project_id: &'a str,
    },
}

#[inline]
fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

pub(crate) fn matches_path(path: &str) -> bool {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    match segs.as_slice() {
        [api, studio, shared]
            if kw(api, "api") && kw(studio, "studio") && kw(shared, "shared-projects") =>
        {
            true
        }
        [api, studio, projects, pid, tail]
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty() =>
        {
            let lower = tail.to_ascii_lowercase();
            DocumentKind::from_segment(&lower).is_some()
                || matches!(lower.as_str(), "access" | "members")
        }
        [api, studio, projects, pid, members, sub]
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty()
                && kw(members, "members")
                && !sub.is_empty() =>
        {
            true
        }
        _ => false,
    }
}

fn parse_route<'a>(req: &'a HttpRequest) -> Option<RouteAction<'a>> {
    let segs: Vec<&'a str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, [api, studio, shared])
            if kw(api, "api") && kw(studio, "studio") && kw(shared, "shared-projects") =>
        {
            Some(RouteAction::SharedProjects)
        }
        (HttpMethod::Get | HttpMethod::Head, [api, studio, projects, pid, tail])
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty() =>
        {
            let lower = tail.to_ascii_lowercase();
            if let Some(kind) = DocumentKind::from_segment(&lower) {
                return Some(RouteAction::GetDocument {
                    project_id: pid,
                    kind,
                });
            }
            match lower.as_str() {
                "access" => Some(RouteAction::GetAccess { project_id: pid }),
                "members" => Some(RouteAction::ListMembers { project_id: pid }),
                _ => None,
            }
        }
        (HttpMethod::Put, [api, studio, projects, pid, tail])
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty() =>
        {
            let lower = tail.to_ascii_lowercase();
            DocumentKind::from_segment(&lower).map(|kind| RouteAction::SaveDocument {
                project_id: pid,
                kind,
            })
        }
        (HttpMethod::Post, [api, studio, projects, pid, members, sub])
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty()
                && kw(members, "members")
                && kw(sub, "respond") =>
        {
            Some(RouteAction::RespondMemberInvite { project_id: pid })
        }
        (HttpMethod::Put, [api, studio, projects, pid, members, member_id])
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty()
                && kw(members, "members")
                && !member_id.is_empty()
                && !kw(member_id, "respond") =>
        {
            Some(RouteAction::SaveMember {
                project_id: pid,
                member_id,
            })
        }
        (HttpMethod::Delete, [api, studio, projects, pid, members, member_id])
            if kw(api, "api")
                && kw(studio, "studio")
                && kw(projects, "projects")
                && !pid.is_empty()
                && kw(members, "members")
                && !member_id.is_empty()
                && !kw(member_id, "respond") =>
        {
            Some(RouteAction::RevokeMember {
                project_id: pid,
                member_id,
            })
        }
        _ => None,
    }
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioProjectPersistenceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(action) = parse_route(req) else {
        return Ok(None);
    };
    if state.config.is_pg17_domain_enabled(PG17_DOMAIN) {
        return pg17::dispatch(state.pg_rw.as_deref(), req, ctx, action).map(Some);
    }
    handlers::dispatch(state, ledger, req, ctx, action).map(Some)
}
