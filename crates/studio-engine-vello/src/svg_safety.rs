//! CPU/GPU 내보내기에서 같은 XML 구조와 외부 자원 금지 규칙을 사용한다.

use std::collections::HashSet;

use roxmltree::{Document, Node};
use serde::{Deserialize, Serialize};

use crate::balloon_layout::fnv1a_64_hex;

const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";
const MAX_SVG_BYTES: usize = 2 * 1024 * 1024;
const MAX_ELEMENTS: usize = 100_000;
const MAX_DEPTH: usize = 128;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgSafetyAuditReport {
    pub safe: bool,
    pub engine_mode: String,
    pub code: String,
    pub reason: String,
    pub issues: Vec<String>,
    pub element_count: usize,
    pub max_depth: usize,
    pub local_reference_count: usize,
    pub has_transparent_background: bool,
    pub snapshot_hash_hex: String,
}

fn allowed_element(name: &str) -> bool {
    matches!(
        name,
        "svg"
            | "g"
            | "defs"
            | "path"
            | "rect"
            | "circle"
            | "ellipse"
            | "line"
            | "polyline"
            | "polygon"
            | "linearGradient"
            | "radialGradient"
            | "stop"
            | "clipPath"
            | "text"
            | "tspan"
            | "title"
            | "desc"
    )
}

fn local_target(value: &str) -> Option<&str> {
    let target = value.trim().strip_prefix("url(#")?.strip_suffix(')')?;
    (!target.is_empty()
        && !target.chars().any(char::is_whitespace)
        && !target.contains(['(', ')', '#', '\'', '"', '\\']))
    .then_some(target)
}

fn opaque_viewport_rect(node: Node<'_, '_>, root: Node<'_, '_>) -> bool {
    if node.tag_name().name() != "rect"
        || matches!(
            node.attribute("fill").unwrap_or("black").trim(),
            "none" | "transparent"
        )
        || ["opacity", "fill-opacity"].iter().any(|name| {
            node.attribute(*name)
                .and_then(|value| value.parse::<f64>().ok())
                == Some(0.0)
        })
    {
        return false;
    }
    if node.attribute("width") == Some("100%") && node.attribute("height") == Some("100%") {
        return true;
    }
    let viewport: Vec<f64> = root
        .attribute("viewBox")
        .unwrap_or("")
        .split(|ch: char| ch.is_whitespace() || ch == ',')
        .filter(|value| !value.is_empty())
        .filter_map(|value| value.parse().ok())
        .collect();
    if viewport.len() != 4 || viewport.iter().any(|value| !value.is_finite()) {
        return false;
    }
    let x = node.attribute("x").unwrap_or("0").parse::<f64>().ok();
    let y = node.attribute("y").unwrap_or("0").parse::<f64>().ok();
    let width = node
        .attribute("width")
        .and_then(|value| value.parse::<f64>().ok());
    let height = node
        .attribute("height")
        .and_then(|value| value.parse::<f64>().ok());
    match (x, y, width, height) {
        (Some(x), Some(y), Some(width), Some(height)) => {
            x <= viewport[0]
                && y <= viewport[1]
                && x + width >= viewport[0] + viewport[2]
                && y + height >= viewport[1] + viewport[3]
        }
        _ => false,
    }
}

/// 정적 벡터·텍스트만 허용한다. 파서가 없거나 구조를 확인하지 못하면 성공으로 간주하지 않는다.
pub fn verify_svg_safety(svg_source: &str) -> SvgSafetyAuditReport {
    let mut report = SvgSafetyAuditReport {
        safe: false,
        engine_mode: "roxmltree-export-audit".into(),
        code: "svg-unsafe-syntax".into(),
        reason: "SVG 구조와 외부 자원 참조를 확인하지 못했어요.".into(),
        issues: Vec::new(),
        element_count: 0,
        max_depth: 0,
        local_reference_count: 0,
        has_transparent_background: false,
        snapshot_hash_hex: fnv1a_64_hex(svg_source.as_bytes()),
    };
    if svg_source.len() > MAX_SVG_BYTES {
        report.issues.push("svg-resource-limit".into());
        return report;
    }
    if svg_source.to_ascii_lowercase().contains("<!doctype") {
        report.issues.push("doctype-external-entity-surface".into());
        return report;
    }
    let document = match Document::parse(svg_source) {
        Ok(document) => document,
        Err(_) => {
            report.issues.push("invalid-svg-xml".into());
            return report;
        }
    };
    let root = document.root_element();
    if root.tag_name().name() != "svg" {
        report.issues.push("missing-svg-root".into());
        return report;
    }
    if document.descendants().any(|node| node.is_pi()) {
        report.issues.push("processing-instruction".into());
    }
    let mut ids = HashSet::new();
    let mut references = Vec::new();
    report.has_transparent_background = true;
    for node in document.descendants().filter(Node::is_element) {
        report.element_count += 1;
        let depth = node.ancestors().filter(Node::is_element).count();
        report.max_depth = report.max_depth.max(depth);
        if report.element_count > MAX_ELEMENTS || depth > MAX_DEPTH {
            report.issues.push("svg-resource-limit".into());
            break;
        }
        let name = node.tag_name().name();
        if !allowed_element(name)
            || node
                .tag_name()
                .namespace()
                .is_some_and(|namespace| namespace != SVG_NAMESPACE)
            || (name == "svg" && node != root)
        {
            report.issues.push(format!("unsupported-element:{name}"));
        }
        if let Some(id) = node.attribute("id") {
            if !ids.insert(id) {
                report.issues.push("duplicate-svg-id".into());
            }
        }
        for attribute in node.attributes() {
            let name = attribute.name().to_ascii_lowercase();
            let value = attribute.value();
            let lower = value.to_ascii_lowercase();
            if name.starts_with("on")
                || matches!(name.as_str(), "href" | "src" | "style" | "base")
                || lower.contains("javascript:")
                || value.contains('\\')
            {
                report.issues.push(format!("unsafe-attribute:{name}"));
            }
            if lower.contains("url(") {
                match local_target(value) {
                    Some(target) => references.push(target),
                    None => report.issues.push("external-or-complex-url".into()),
                }
            }
        }
        if opaque_viewport_rect(node, root) {
            report.has_transparent_background = false;
        }
    }
    for target in references {
        if ids.contains(target) {
            report.local_reference_count += 1;
        } else {
            report.issues.push("missing-local-reference".into());
        }
    }
    report.issues.sort();
    report.issues.dedup();
    report.safe = report.issues.is_empty();
    if report.safe {
        report.code = "ok".into();
        report.reason = "정적 SVG 구조와 외부 자원 차단 검증을 통과했어요.".into();
    } else {
        report.reason = format!("차단된 SVG 구문: {}", report.issues.join(", "));
    }
    report
}
