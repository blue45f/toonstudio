//! 원문 경로가 집계 키가 되지 않도록 등록된 템플릿의 정적 문자열만 반환한다.
use std::collections::HashMap;
use std::sync::LazyLock;
const ROUTES: &str = include_str!("routes.txt");

#[derive(Default)]
struct Node {
    paths: HashMap<&'static str, Node>,
    param: Option<Box<Node>>,
    route: Option<&'static str>,
}
impl Node {
    fn build() -> Self {
        let mut root = Node::default();
        for path in ROUTES.lines() {
            let mut node = &mut root;
            for part in path.split('/').skip(1) {
                node = if part.starts_with(':') {
                    node.param.get_or_insert_with(Box::default)
                } else {
                    node.paths.entry(part).or_default()
                };
            }
            node.route = Some(path);
        }
        root
    }
    fn find(&self, mut path: std::str::Split<'_, char>) -> Option<&'static str> {
        let Some(part) = path.next() else {
            return self.route;
        };
        if part.is_empty() {
            return None;
        }
        self.paths
            .get(part)
            .and_then(|node| node.find(path.clone()))
            .or_else(|| self.param.as_ref()?.find(path))
    }
}
fn lookup(method: &str, path: &str) -> Option<&'static str> {
    static ROOT: LazyLock<Node> = LazyLock::new(Node::build);
    // 여러 Rust 처리기가 빈 구간을 건너뛴다. 일반 경로에는 복사가 필요 없다.
    let compact;
    let path = if path.contains("//") {
        compact = path
            .split('/')
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("/");
        compact.as_str()
    } else {
        path.trim_matches('/')
    };
    // 잠금 해제는 디렉터리를 포함한 나머지 경로 전체가 한 소재 키다.
    if method == "DELETE" && path.starts_with("api/production/locks/") {
        return Some("/api/production/locks/:assetKey");
    }
    if let Some(tail) = path.strip_prefix("api/creator-marketplace/") {
        return ROOT
            .paths
            .get("api")?
            .paths
            .get("creator")?
            .paths
            .get("marketplace")?
            .find(tail.split('/'));
    }
    ROOT.find(path.split('/'))
}

pub(super) fn template(method: &str, path: &str, target: &str) -> &'static str {
    if let Some(route) = lookup(method, path) {
        return route;
    }
    // 예약·상거래는 식별자 안의 %2F를 경로 구분자로 해석하지 않는다.
    let raw = target.split(['?', '#']).next().unwrap_or_default();
    if raw.contains("%2F") || raw.contains("%2f") {
        if let Some(route) = lookup(method, &raw.to_ascii_lowercase()) {
            return route;
        }
    }
    "/unmatched"
}
#[cfg(test)]
mod tests {
    use crate::http_types::parse_request_target;
    fn label(method: &str, target: &str) -> &'static str {
        let (_, path, _, _) = parse_request_target(target);
        super::template(method, &path, target)
    }

    #[test]
    fn native_routes_keep_identifiers_out_of_labels() {
        for (method, target, route) in [
            (
                "POST",
                "/api//collaborations///posts",
                "/api/collaborations/posts",
            ),
            (
                "GET",
                "//API//studio//projects//ProjA//SCENE-CARDS//",
                "/api/studio/projects/:projectId/scene-cards",
            ),
            (
                "POST",
                "/api/studio-ai/comic-director/sessions/user-input/approve",
                "/api/studio-ai/comic-director/sessions/:sessionId/approve",
            ),
            (
                "HEAD",
                "/api/studio-ai/comic-director/sessions/user-input/jobs/private/events",
                "/api/studio-ai/comic-director/sessions/:sessionId/jobs/:jobId/events",
            ),
            (
                "DELETE",
                "/api/studio-project-graph/artifacts/private/version-shares/secret",
                "/api/studio-project-graph/artifacts/:artifactId/version-shares/:linkId",
            ),
            (
                "GET",
                "//api//creator-marketplace//RESOURCES//private",
                "/api/creator/marketplace/resources/:id",
            ),
            (
                "GET",
                "/api/creator-marketplace/resources/mine",
                "/api/creator/marketplace/resources/mine",
            ),
            (
                "DELETE",
                "/api/production/locks/ep1/cut01.clip",
                "/api/production/locks/:assetKey",
            ),
            (
                "DELETE",
                "/api//production//locks/ep1%2Fcut01.clip",
                "/api/production/locks/:assetKey",
            ),
            (
                "DELETE",
                "/api/production/locks/acquire",
                "/api/production/locks/:assetKey",
            ),
            (
                "POST",
                "/api/production/locks/acquire",
                "/api/production/locks/acquire",
            ),
            ("POST", "/api/production/locks/ep1/cut01.clip", "/unmatched"),
            (
                "GET",
                "/api/studio/space/bookings/%5B%22WorkA%22%2C%22room%2F1%22%5D",
                "/api/studio/space/bookings/:scopeKey",
            ),
            (
                "POST",
                "/api/commerce/market/Rel%2fCase/orders?x=private",
                "/api/commerce/market/:id/orders",
            ),
            (
                "PATCH",
                "/api/admin/commerce/market/PubA%2FPkgB/price",
                "/api/admin/commerce/market/:id/price",
            ),
            (
                "GET",
                "/api/not-a-route?x=/api/production/locks/private%2Fkey",
                "/unmatched",
            ),
        ] {
            assert_eq!(label(method, target), route, "{method} {target}");
        }
    }
    #[test]
    fn registered_paths_have_static_labels() {
        for pattern in super::ROUTES.lines() {
            let path = pattern
                .split('/')
                .map(|part| {
                    if part.starts_with(':') {
                        "user-input"
                    } else {
                        part
                    }
                })
                .collect::<Vec<_>>()
                .join("/");
            assert_eq!(label("GET", &path), pattern);
        }
        assert_eq!(
            label("GET", "/api/creator/works/private/team/document/"),
            "/api/creator/works/:id/team/document"
        );
        assert_eq!(label("GET", "/api/not-a-route/private"), "/unmatched");
        assert_eq!(
            label("GET", "/api/creator/works//team/document"),
            "/unmatched"
        );
    }
}
