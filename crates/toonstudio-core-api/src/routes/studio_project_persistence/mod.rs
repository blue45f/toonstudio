#![forbid(unsafe_code)]
//! 프로젝트 기획·생성 문서 및 멤버 공유 권한 원장(`/api/studio/projects/*`, `/api/studio/shared-projects`, 16개 라우트).

mod creation_docs;
mod documents;
mod documents_story;
mod handlers;
mod ledger;

#[cfg(test)]
mod tests;

pub use ledger::{
    StudioProjectDocRecord, StudioProjectMemberRecord, StudioProjectPersistenceLedger,
};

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

pub(crate) fn matches_path(path: &str) -> bool {
    let trimmed = path.trim_end_matches('/');
    if trimmed.eq_ignore_ascii_case("/api/studio/shared-projects") {
        return true;
    }
    let Some(rest) = trimmed.strip_prefix("/api/studio/projects/").or_else(|| {
        trimmed
            .get(..21)
            .filter(|p| p.eq_ignore_ascii_case("/api/studio/projects/"))
            .map(|_| &trimmed[21..])
    }) else {
        return false;
    };
    let segs: Vec<&str> = rest.split('/').collect();
    match segs.as_slice() {
        [pid, tail] if !pid.is_empty() => {
            let lower = tail.to_ascii_lowercase();
            DocumentKind::from_segment(&lower).is_some()
                || matches!(lower.as_str(), "access" | "members")
        }
        [pid, m, sub]
            if !pid.is_empty() && m.eq_ignore_ascii_case("members") && !sub.is_empty() =>
        {
            true
        }
        _ => false,
    }
}

fn parse_route<'a>(req: &'a HttpRequest) -> Option<RouteAction<'a>> {
    let raw = req.path.trim_end_matches('/');
    if raw.eq_ignore_ascii_case("/api/studio/shared-projects") {
        return matches!(req.method, HttpMethod::Get | HttpMethod::Head)
            .then_some(RouteAction::SharedProjects);
    }
    if raw.len() <= 21 || !raw[..21].eq_ignore_ascii_case("/api/studio/projects/") {
        return None;
    }
    let segs: Vec<&str> = raw[21..].split('/').collect();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, [pid, tail]) if !pid.is_empty() => {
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
        (HttpMethod::Put, [pid, tail]) if !pid.is_empty() => {
            let lower = tail.to_ascii_lowercase();
            DocumentKind::from_segment(&lower).map(|kind| RouteAction::SaveDocument {
                project_id: pid,
                kind,
            })
        }
        (HttpMethod::Post, [pid, m, sub])
            if !pid.is_empty()
                && m.eq_ignore_ascii_case("members")
                && sub.eq_ignore_ascii_case("respond") =>
        {
            Some(RouteAction::RespondMemberInvite { project_id: pid })
        }
        (HttpMethod::Put, [pid, m, member_id])
            if !pid.is_empty()
                && m.eq_ignore_ascii_case("members")
                && !member_id.is_empty()
                && !member_id.eq_ignore_ascii_case("respond") =>
        {
            Some(RouteAction::SaveMember {
                project_id: pid,
                member_id,
            })
        }
        (HttpMethod::Delete, [pid, m, member_id])
            if !pid.is_empty()
                && m.eq_ignore_ascii_case("members")
                && !member_id.is_empty()
                && !member_id.eq_ignore_ascii_case("respond") =>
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
    handlers::dispatch(state, ledger, req, ctx, action).map(Some)
}
