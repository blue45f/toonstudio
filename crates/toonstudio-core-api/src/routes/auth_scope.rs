#![forbid(unsafe_code)]
//! 조직 SSO 라우트 경로 판정 헬퍼 (프록시 의존성 없이 네이티브 디스패처와 도메인 모듈이 공유).

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(crate) fn is_org_sso(path: &str) -> bool {
    let collapsed = super::native_dispatch::collapsed_lower_path(path);
    collapsed
        .strip_prefix("/api/production/organizations/")
        .and_then(|p| p.split_once('/'))
        .is_some_and(|(id, rest)| !id.is_empty() && matches_prefix(rest, "sso"))
}
