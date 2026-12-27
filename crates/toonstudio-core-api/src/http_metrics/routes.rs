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
pub(super) fn template(path: &str) -> &'static str {
    static ROOT: LazyLock<Node> = LazyLock::new(Node::build);
    let path = path.strip_suffix('/').unwrap_or(path);
    path.strip_prefix('/')
        .and_then(|s| ROOT.find(s.split('/')))
        .unwrap_or("/unmatched")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn registered_paths_have_static_labels() {
        for pattern in ROUTES.lines() {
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
            assert_eq!(template(&path), pattern);
        }
        assert_eq!(
            template("/api/creator/works/private/team/document/"),
            "/api/creator/works/:id/team/document"
        );
        assert_eq!(template("/api/not-a-route/private"), "/unmatched");
        assert_eq!(template("/api/creator/works//team/document"), "/unmatched");
    }
}
