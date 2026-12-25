#![forbid(unsafe_code)]
//! 순수 안전 Rust 비-DTD XML 파서, W3C Exclusive XML Canonicalization(`xml-exc-c14n#`),
//! Enveloped XML-DSig(RSA-SHA256 / RSA-SHA1) 서명 검증 및 Anti-XSW 방어.

use std::collections::{BTreeMap, BTreeSet, HashSet};

use crate::crypto::{constant_time_eq, sha256};
use crate::realtime::ws::handshake::sha1_digest;
use crate::routes::education::rsa_rs256::{rs1_verify, rs256_verify};

use super::crypto_x509::{decode_base64_std_relaxed, ParsedX509Cert};

pub const NS_SAMLP: &str = "urn:oasis:names:tc:SAML:2.0:protocol";
pub const NS_SAML: &str = "urn:oasis:names:tc:SAML:2.0:assertion";
pub const NS_DSIG: &str = "http://www.w3.org/2000/09/xmldsig#";
pub const NS_EXC_C14N: &str = "http://www.w3.org/2001/10/xml-exc-c14n#";
pub const NS_XML: &str = "http://www.w3.org/XML/1998/namespace";

const ALG_ENVELOPED_SIG: &str = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";
const ALG_SHA256: &str = "http://www.w3.org/2001/04/xmlenc#sha256";
const ALG_SHA1: &str = "http://www.w3.org/2000/09/xmldsig#sha1";
const ALG_RSA_SHA256: &str = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const ALG_RSA_SHA1: &str = "http://www.w3.org/2000/09/xmldsig#rsa-sha1";
const STATUS_SUCCESS: &str = "urn:oasis:names:tc:SAML:2.0:status:Success";
const CM_BEARER: &str = "urn:oasis:names:tc:SAML:2.0:cm:bearer";

const MAX_XML_BYTES: usize = 256 * 1024;
const MAX_XML_DEPTH: usize = 64;
const MAX_XML_NODES: usize = 10_000;

#[derive(Debug, Clone)]
pub struct XmlAttr {
    pub qname: String,
    pub prefix: Option<String>,
    pub local: String,
    pub namespace: Option<String>,
    pub value: String,
}

#[derive(Debug, Clone)]
pub enum XmlNode {
    Element(XmlElement),
    Text(String),
}

#[derive(Debug, Clone)]
pub struct XmlElement {
    pub node_id: usize,
    pub qname: String,
    pub prefix: Option<String>,
    pub local: String,
    pub namespace: Option<String>,
    pub ns_decls: Vec<(Option<String>, String)>,
    pub attrs: Vec<XmlAttr>,
    pub children: Vec<XmlNode>,
}

impl XmlElement {
    pub fn attr(&self, local_name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|a| a.prefix.is_none() && a.local == local_name)
            .map(|a| a.value.as_str())
    }
    pub fn child_elements(&self) -> impl Iterator<Item = &XmlElement> {
        self.children.iter().filter_map(|n| match n {
            XmlNode::Element(el) => Some(el),
            XmlNode::Text(_) => None,
        })
    }
    pub fn children_by_ns_local<'a>(&'a self, ns: &'a str, local: &'a str) -> impl Iterator<Item = &'a XmlElement> {
        self.child_elements().filter(move |el| el.namespace.as_deref() == Some(ns) && el.local == local)
    }
    pub fn children_by_local<'a>(&'a self, local: &'a str) -> impl Iterator<Item = &'a XmlElement> {
        self.child_elements().filter(move |el| el.local == local)
    }
    pub fn text_content(&self) -> String {
        let mut out = String::new();
        for child in &self.children {
            match child {
                XmlNode::Text(t) => out.push_str(t),
                XmlNode::Element(el) => out.push_str(&el.text_content()),
            }
        }
        out
    }
}

#[derive(Debug, Clone)]
pub struct VerifiedSamlDom {
    pub response_destination: Option<String>,
    pub response_in_response_to: Option<String>,
    pub response_issuer: Option<String>,
    pub assertion_id: String,
    pub assertion_issuer: Option<String>,
    pub name_id: Option<String>,
    pub subject_recipient: Option<String>,
    pub subject_not_on_or_after: Option<String>,
    pub subject_in_response_to: Option<String>,
    pub conditions_not_before: Option<String>,
    pub conditions_not_on_or_after: Option<String>,
    pub audiences: Vec<String>,
    pub attributes: BTreeMap<String, Vec<String>>,
}

// ── 엄격한 비-DTD XML 파서 ───────────────────────────────────────────────────

pub fn parse_xml(raw: &str) -> Result<XmlElement, String> {
    if raw.is_empty() || raw.len() > MAX_XML_BYTES {
        return Err("XML 크기가 허용 범위를 벗어났어요.".into());
    }
    let normalized = normalize_xml_line_endings(raw.strip_prefix('\u{feff}').unwrap_or(raw));
    let mut p = XmlParser { src: normalized.as_bytes(), text: &normalized, pos: 0, next_id: 1, node_count: 0 };
    p.skip_prolog()?;
    let root = p.parse_element(&BTreeMap::new(), 0)?;
    p.skip_misc()?;
    if p.pos != p.src.len() {
        return Err("XML 루트 뒤에 불필요한 내용이 있어요.".into());
    }
    Ok(root)
}

fn normalize_xml_line_endings(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\r' {
            if chars.peek() == Some(&'\n') {
                chars.next();
            }
            out.push('\n');
        } else {
            out.push(c);
        }
    }
    out
}

struct XmlParser<'a> {
    src: &'a [u8],
    text: &'a str,
    pos: usize,
    next_id: usize,
    node_count: usize,
}

impl<'a> XmlParser<'a> {
    fn rest(&self) -> &'a str {
        &self.text[self.pos..]
    }
    fn starts_with(&self, s: &str) -> bool {
        self.rest().starts_with(s)
    }
    fn skip_ws(&mut self) {
        while self.pos < self.src.len() && matches!(self.src[self.pos], b' ' | b'\t' | b'\n' | b'\r') { self.pos += 1; }
    }
    fn skip_prolog(&mut self) -> Result<(), String> {
        self.skip_ws();
        if self.starts_with("<?xml") && self.src.get(self.pos + 5).is_some_and(|b| matches!(b, b' ' | b'\t' | b'\n' | b'?')) {
            let end = self.rest().find("?>").ok_or("XML 선언이 닫히지 않았어요.")?;
            self.pos += end + 2;
        }
        self.skip_misc()
    }
    fn skip_misc(&mut self) -> Result<(), String> {
        loop {
            self.skip_ws();
            if self.starts_with("<!--") { self.skip_comment()?; }
            else if self.starts_with("<?") { return Err("invalid_xml: XML 처리 지시문(PI)은 허용되지 않아요.".into()); }
            else if self.starts_with("<!") { return Err("XML DTD 또는 ENTITY 선언은 허용되지 않아요.".into()); }
            else { return Ok(()); }
        }
    }
    fn skip_comment(&mut self) -> Result<(), String> {
        self.pos += 4;
        let end = self.rest().find("-->").ok_or("XML 주석이 닫히지 않았어요.")?;
        if self.rest()[..end].contains("--") { return Err("XML 주석 안에 '--'가 들어갈 수 없어요.".into()); }
        self.pos += end + 3;
        Ok(())
    }
    fn read_name(&mut self) -> Result<String, String> {
        let start = self.pos;
        while let Some(ch) = self.rest().chars().next() {
            let ok = if self.pos == start { ch.is_alphabetic() || ch == '_' || ch == ':' } else { ch.is_alphanumeric() || matches!(ch, '_' | '-' | '.' | ':') };
            if !ok { break; }
            self.pos += ch.len_utf8();
        }
        if self.pos == start { return Err("XML 이름이 비어 있어요.".into()); }
        Ok(self.text[start..self.pos].to_string())
    }
    fn read_attr_value(&mut self) -> Result<String, String> {
        let quote = *self.src.get(self.pos).ok_or("속성 값 따옴표가 없어요.")?;
        if quote != b'"' && quote != b'\'' { return Err("속성 값은 따옴표로 감싸야 해요.".into()); }
        self.pos += 1;
        let start = self.pos;
        while self.pos < self.src.len() && self.src[self.pos] != quote {
            if self.src[self.pos] == b'<' { return Err("속성 값 안에 '<'가 들어갈 수 없어요.".into()); }
            self.pos += 1;
        }
        if self.pos >= self.src.len() { return Err("속성 값이 닫히지 않았어요.".into()); }
        let raw = &self.text[start..self.pos];
        self.pos += 1;
        unescape_xml_text(raw, true)
    }

    fn parse_element(
        &mut self,
        parent_ns: &BTreeMap<Option<String>, String>,
        depth: usize,
    ) -> Result<XmlElement, String> {
        if depth > MAX_XML_DEPTH {
            return Err("XML 중첩 깊이가 제한을 초과했어요.".into());
        }
        self.node_count += 1;
        if self.node_count > MAX_XML_NODES {
            return Err("XML 노드 수가 제한을 초과했어요.".into());
        }
        if !self.starts_with("<") || self.starts_with("</") || self.starts_with("<!") {
            return Err("XML 요소 시작 태그가 올바르지 않아요.".into());
        }
        self.pos += 1;
        let qname = self.read_name()?;
        let (prefix, local) = split_qname(&qname)?;
        let node_id = self.next_id;
        self.next_id += 1;

        let (ns_decls, raw_attrs, self_closing) = self.parse_open_tag_attrs()?;
        let cur_ns = overlay_ns(parent_ns, &ns_decls);
        let elem_ns = resolve_prefix(&prefix, &cur_ns, true)?;

        let mut attrs = Vec::with_capacity(raw_attrs.len());
        let mut seen_expanded = HashSet::new();
        for (aq, val) in raw_attrs {
            let (apfx, aloc) = split_qname(&aq)?;
            let ans = if apfx.is_some() { resolve_prefix(&apfx, &cur_ns, false)? } else { None };
            if !seen_expanded.insert((ans.clone(), aloc.clone())) {
                return Err("동일한 확장 이름의 중복 XML 속성이 있어요.".into());
            }
            attrs.push(XmlAttr { qname: aq, prefix: apfx, local: aloc, namespace: ans, value: val });
        }

        let children = if self_closing {
            Vec::new()
        } else {
            self.parse_children(&qname, &cur_ns, depth)?
        };
        Ok(XmlElement { node_id, qname, prefix, local, namespace: elem_ns, ns_decls, attrs, children })
    }

    #[allow(clippy::type_complexity)]
    fn parse_open_tag_attrs(&mut self) -> Result<(Vec<(Option<String>, String)>, Vec<(String, String)>, bool), String> {
        let mut ns_decls = Vec::new();
        let mut raw_attrs = Vec::new();
        let mut seen_qnames = HashSet::new();
        loop {
            let before = self.pos;
            self.skip_ws();
            if self.starts_with("/>") {
                self.pos += 2;
                return Ok((ns_decls, raw_attrs, true));
            }
            if self.starts_with(">") {
                self.pos += 1;
                return Ok((ns_decls, raw_attrs, false));
            }
            if self.pos == before {
                return Err("XML 속성 사이에 공백이 필요해요.".into());
            }
            let attr_qname = self.read_name()?;
            if !seen_qnames.insert(attr_qname.clone()) {
                return Err(format!("중복 XML 속성입니다: {attr_qname}"));
            }
            self.skip_ws();
            if !self.starts_with("=") {
                return Err("XML 속성에 '='가 없어요.".into());
            }
            self.pos += 1;
            self.skip_ws();
            let val = self.read_attr_value()?;
            if attr_qname == "xmlns" {
                ns_decls.push((None, val));
            } else if let Some(pfx) = attr_qname.strip_prefix("xmlns:") {
                if pfx.is_empty() || pfx.contains(':') {
                    return Err("네임스페이스 접두사가 올바르지 않아요.".into());
                }
                ns_decls.push((Some(pfx.to_string()), val));
            } else {
                raw_attrs.push((attr_qname, val));
            }
        }
    }

    fn parse_children(
        &mut self,
        qname: &str,
        cur_ns: &BTreeMap<Option<String>, String>,
        depth: usize,
    ) -> Result<Vec<XmlNode>, String> {
        let mut children = Vec::new();
        loop {
            if self.pos >= self.src.len() {
                return Err(format!("닫히지 않은 XML 요소: {qname}"));
            }
            if self.starts_with("</") {
                self.pos += 2;
                let close_name = self.read_name()?;
                self.skip_ws();
                if !self.starts_with(">") || close_name != qname {
                    return Err(format!("XML 종료 태그 불일치: {qname} != {close_name}"));
                }
                self.pos += 1;
                return Ok(children);
            }
            if self.starts_with("<!--") {
                self.skip_comment()?;
            } else if self.starts_with("<![CDATA[") {
                self.pos += 9;
                let end = self.rest().find("]]>").ok_or("CDATA가 닫히지 않았어요.")?;
                children.push(XmlNode::Text(self.rest()[..end].to_string()));
                self.pos += end + 3;
            } else if self.starts_with("<?") {
                return Err("invalid_xml: XML 처리 지시문(PI)은 허용되지 않아요.".into());
            } else if self.starts_with("<!") {
                return Err("XML DTD 또는 ENTITY 선언은 허용되지 않아요.".into());
            } else if self.starts_with("<") {
                children.push(XmlNode::Element(self.parse_element(cur_ns, depth + 1)?));
            } else {
                let start = self.pos;
                while self.pos < self.src.len() && self.src[self.pos] != b'<' {
                    self.pos += 1;
                }
                children.push(XmlNode::Text(unescape_xml_text(&self.text[start..self.pos], false)?));
            }
        }
    }
}

fn split_qname(qname: &str) -> Result<(Option<String>, String), String> {
    if let Some((pfx, local)) = qname.split_once(':') {
        if pfx.is_empty() || local.is_empty() || local.contains(':') {
            return Err(format!("올바르지 않은 XML QName: {qname}"));
        }
        Ok((Some(pfx.to_string()), local.to_string()))
    } else {
        Ok((None, qname.to_string()))
    }
}

fn resolve_prefix(
    prefix: &Option<String>,
    scope: &BTreeMap<Option<String>, String>,
    allow_default: bool,
) -> Result<Option<String>, String> {
    match prefix {
        None => Ok(allow_default.then(|| scope.get(&None).cloned()).flatten()),
        Some(pfx) if pfx == "xml" => Ok(Some(NS_XML.to_string())),
        Some(pfx) => scope
            .get(&Some(pfx.clone()))
            .cloned()
            .map(Some)
            .ok_or_else(|| format!("선언되지 않은 XML 네임스페이스 접두사: {pfx}")),
    }
}

fn unescape_xml_text(raw: &str, is_attr: bool) -> Result<String, String> {
    let mut out = String::with_capacity(raw.len());
    let (mut i, bytes) = (0, raw.as_bytes());
    while i < bytes.len() {
        if bytes[i] == b'&' {
            let tail = &raw[i + 1..];
            let semi = tail.find(';').ok_or("닫히지 않은 XML 엔티티 참조예요.")?;
            let ent = &tail[..semi];
            match ent {
                "amp" => out.push('&'),
                "lt" => out.push('<'),
                "gt" => out.push('>'),
                "quot" => out.push('"'),
                "apos" => out.push('\''),
                _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                    let cp = u32::from_str_radix(&ent[2..], 16).map_err(|_| "올바르지 않은 16진 문자 참조예요.")?;
                    out.push(decode_xml_char(cp)?);
                }
                _ if ent.starts_with('#') => {
                    let cp = ent[1..].parse::<u32>().map_err(|_| "올바르지 않은 10진 문자 참조예요.")?;
                    out.push(decode_xml_char(cp)?);
                }
                _ => return Err(format!("허용되지 않은 XML 엔티티 참조입니다: &{ent};")),
            }
            i += semi + 2;
        } else if is_attr && matches!(bytes[i], b'\t' | b'\n' | b'\r') {
            out.push(' ');
            i += 1;
        } else {
            let ch = raw[i..].chars().next().ok_or("UTF-8 오류")?;
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    Ok(out)
}

fn decode_xml_char(cp: u32) -> Result<char, String> {
    let valid = matches!(cp, 0x9 | 0xA | 0xD | 0x20..=0xD7FF | 0xE000..=0xFFFD | 0x10000..=0x10FFFF);
    if !valid {
        return Err("유효하지 않은 XML 문자 코드포인트예요.".into());
    }
    char::from_u32(cp).ok_or_else(|| "유효하지 않은 Unicode 코드포인트예요.".to_string())
}

// ── W3C Exclusive XML Canonicalization (`xml-exc-c14n#`) ─────────────────────

pub fn exclusive_c14n(
    elem: &XmlElement,
    inherited_ns: &BTreeMap<Option<String>, String>,
    exclude_node_id: Option<usize>,
    inclusive_prefixes: &HashSet<String>,
) -> String {
    let mut out = String::new();
    render_exc_c14n(elem, inherited_ns, &BTreeMap::new(), exclude_node_id, inclusive_prefixes, &mut out);
    out
}

fn render_exc_c14n(
    elem: &XmlElement,
    parent_in_scope: &BTreeMap<Option<String>, String>,
    parent_rendered: &BTreeMap<Option<String>, String>,
    exclude_node_id: Option<usize>,
    inclusive_prefixes: &HashSet<String>,
    out: &mut String,
) {
    let in_scope = overlay_ns(parent_in_scope, &elem.ns_decls);
    let mut utilized: BTreeSet<Option<String>> = BTreeSet::new();
    utilized.insert(elem.prefix.clone());
    utilized.extend(elem.attrs.iter().filter_map(|a| a.prefix.clone().map(Some)));
    for inc in inclusive_prefixes {
        if inc == "#default" && (in_scope.contains_key(&None) || parent_rendered.contains_key(&None)) {
            utilized.insert(None);
        } else if inc != "#default" && in_scope.contains_key(&Some(inc.clone())) {
            utilized.insert(Some(inc.clone()));
        }
    }
    let (mut next_rendered, mut emit_ns) = (parent_rendered.clone(), Vec::new());
    for pfx in utilized.into_iter().filter(|p| p.as_deref() != Some("xml")) {
        match pfx {
            None => {
                let active = in_scope.get(&None).map(String::as_str).unwrap_or("");
                if active != parent_rendered.get(&None).map(String::as_str).unwrap_or("") {
                    emit_ns.push((None, active.to_string()));
                    if active.is_empty() { next_rendered.remove(&None); } else { next_rendered.insert(None, active.to_string()); }
                }
            }
            Some(name) => if let Some(active) = in_scope.get(&Some(name.clone())).filter(|u| !u.is_empty()) {
                if parent_rendered.get(&Some(name.clone())) != Some(active) {
                    emit_ns.push((Some(name.clone()), active.clone()));
                    next_rendered.insert(Some(name), active.clone());
                }
            },
        }
    }
    emit_ns.sort_by(|a, b| a.0.cmp(&b.0));
    let mut sorted_attrs: Vec<&XmlAttr> = elem.attrs.iter().collect();
    sorted_attrs.sort_by(|a, b| a.namespace.as_deref().unwrap_or("").cmp(b.namespace.as_deref().unwrap_or("")).then_with(|| a.local.cmp(&b.local)));

    out.push('<');
    out.push_str(&elem.qname);
    for (pfx, uri) in emit_ns {
        match pfx {
            None => out.push_str(" xmlns=\""),
            Some(name) => { out.push_str(" xmlns:"); out.push_str(&name); out.push_str("=\""); }
        }
        push_c14n_attr(out, &uri);
        out.push('"');
    }
    for attr in sorted_attrs {
        out.push(' '); out.push_str(&attr.qname); out.push_str("=\""); push_c14n_attr(out, &attr.value); out.push('"');
    }
    out.push('>');
    for child in &elem.children {
        match child {
            XmlNode::Text(t) => push_c14n_text(out, t),
            XmlNode::Element(el) if exclude_node_id != Some(el.node_id) => {
                render_exc_c14n(el, &in_scope, &next_rendered, exclude_node_id, inclusive_prefixes, out);
            }
            XmlNode::Element(_) => {}
        }
    }
    out.push_str("</"); out.push_str(&elem.qname); out.push('>');
}

fn push_c14n_attr(out: &mut String, val: &str) {
    for ch in val.chars() {
        match ch { '&' => out.push_str("&amp;"), '<' => out.push_str("&lt;"), '"' => out.push_str("&quot;"), '\t' => out.push_str("&#x9;"), '\n' => out.push_str("&#xA;"), '\r' => out.push_str("&#xD;"), _ => out.push(ch) }
    }
}
fn push_c14n_text(out: &mut String, val: &str) {
    for ch in val.chars() {
        match ch { '&' => out.push_str("&amp;"), '<' => out.push_str("&lt;"), '>' => out.push_str("&gt;"), '\r' => out.push_str("&#xD;"), _ => out.push(ch) }
    }
}

// ── SAML Response XML-DSig 서명 검증 & Anti-XSW 구조 검사 ────────────────────

pub fn parse_and_verify_saml_response(xml: &str, idp_cert: &ParsedX509Cert) -> Result<VerifiedSamlDom, String> {
    let root = parse_xml(xml)?;
    if root.namespace.as_deref() != Some(NS_SAMLP) || root.local != "Response" {
        return Err("루트 요소가 SAML 2.0 Response가 아니에요.".into());
    }
    let (mut seen_ids, mut total_assertions) = (HashSet::new(), 0_usize);
    audit_tree_invariants(&root, &mut seen_ids, &mut total_assertions)?;

    let status_code = root
        .children_by_ns_local(NS_SAMLP, "Status")
        .next()
        .and_then(|s| s.children_by_ns_local(NS_SAMLP, "StatusCode").next())
        .and_then(|el| el.attr("Value"))
        .unwrap_or("");
    if status_code != STATUS_SUCCESS {
        return Err("SAML 응답 상태가 Success가 아니에요.".into());
    }

    let direct_assertions: Vec<&XmlElement> = root.children_by_ns_local(NS_SAML, "Assertion").collect();
    if direct_assertions.len() != 1 || total_assertions != 1 {
        return Err("SAML Response는 정확히 하나의 직계 Assertion만 포함해야 해요.".into());
    }
    let assertion = direct_assertions[0];
    let assertion_id = assertion
        .attr("ID")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("SAML Assertion ID가 없어요.")?
        .to_string();

    let root_ns = overlay_ns(&BTreeMap::new(), &root.ns_decls);
    verify_enveloped_assertion_signature(assertion, &assertion_id, &root_ns, idp_cert)?;
    extract_verified_dom(&root, assertion, assertion_id)
}

fn extract_verified_dom(
    root: &XmlElement,
    assertion: &XmlElement,
    assertion_id: String,
) -> Result<VerifiedSamlDom, String> {
    let opt_trim = |s: Option<&str>| s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let issuer_of = |el: &XmlElement| {
        el.children_by_ns_local(NS_SAML, "Issuer")
            .next()
            .map(|i| i.text_content().trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let subject = assertion.children_by_ns_local(NS_SAML, "Subject").next();
    let name_id = subject
        .and_then(|s| s.children_by_ns_local(NS_SAML, "NameID").next())
        .map(|el| el.text_content().trim().to_string())
        .filter(|s| !s.is_empty());
    let scd = match subject {
        Some(s) => {
            let confirmations: Vec<&XmlElement> =
                s.children_by_ns_local(NS_SAML, "SubjectConfirmation").collect();
            if confirmations.is_empty() {
                None
            } else {
                let bearer = confirmations
                    .into_iter()
                    .find(|sc| sc.attr("Method").map(str::trim) == Some(CM_BEARER))
                    .ok_or_else(|| {
                        "SAML SubjectConfirmation Method가 bearer가 아니에요.".to_string()
                    })?;
                bearer.children_by_ns_local(NS_SAML, "SubjectConfirmationData").next()
            }
        }
        None => None,
    };
    let cond = assertion.children_by_ns_local(NS_SAML, "Conditions").next();
    let mut audiences = Vec::new();
    if let Some(c) = cond {
        for ar in c.children_by_ns_local(NS_SAML, "AudienceRestriction") {
            for aud in ar.children_by_ns_local(NS_SAML, "Audience") {
                let t = aud.text_content().trim().to_string();
                if !t.is_empty() {
                    audiences.push(t);
                }
            }
        }
    }
    let mut attributes: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for stmt in assertion.children_by_ns_local(NS_SAML, "AttributeStatement") {
        for attr in stmt.children_by_ns_local(NS_SAML, "Attribute") {
            if let Some(name) = opt_trim(attr.attr("Name")) {
                let vals = attr.children_by_ns_local(NS_SAML, "AttributeValue")
                    .map(|v| v.text_content().trim().to_string())
                    .filter(|s| !s.is_empty());
                attributes.entry(name).or_default().extend(vals);
            }
        }
    }
    Ok(VerifiedSamlDom {
        response_destination: opt_trim(root.attr("Destination")), response_in_response_to: opt_trim(root.attr("InResponseTo")),
        response_issuer: issuer_of(root), assertion_id, assertion_issuer: issuer_of(assertion), name_id,
        subject_recipient: opt_trim(scd.and_then(|d| d.attr("Recipient"))),
        subject_not_on_or_after: opt_trim(scd.and_then(|d| d.attr("NotOnOrAfter"))),
        subject_in_response_to: opt_trim(scd.and_then(|d| d.attr("InResponseTo"))),
        conditions_not_before: opt_trim(cond.and_then(|c| c.attr("NotBefore"))),
        conditions_not_on_or_after: opt_trim(cond.and_then(|c| c.attr("NotOnOrAfter"))),
        audiences, attributes,
    })
}

fn audit_tree_invariants(elem: &XmlElement, seen_ids: &mut HashSet<String>, total_assertions: &mut usize) -> Result<(), String> {
    if elem.local == "Assertion" { *total_assertions += 1; }
    for attr in &elem.attrs {
        let is_unprefixed_id = attr.prefix.is_none() && matches!(attr.local.as_str(), "ID" | "Id" | "id");
        let is_xml_id = (attr.prefix.as_deref() == Some("xml") || attr.namespace.as_deref() == Some(NS_XML))
            && attr.local == "id";
        if is_unprefixed_id || is_xml_id {
            let normalized = attr.value.trim();
            if normalized.is_empty() || !seen_ids.insert(normalized.to_string()) {
                return Err("SAML 문서에 중복되거나 비어 있는 ID 속성이 있어요.".into());
            }
        }
    }
    for child in elem.child_elements() { audit_tree_invariants(child, seen_ids, total_assertions)?; }
    Ok(())
}

fn verify_enveloped_assertion_signature(
    assertion: &XmlElement,
    assertion_id: &str,
    parent_ns: &BTreeMap<Option<String>, String>,
    idp_cert: &ParsedX509Cert,
) -> Result<(), String> {
    let sigs: Vec<&XmlElement> = assertion.children_by_ns_local(NS_DSIG, "Signature").collect();
    if sigs.len() != 1 { return Err("SAML Assertion에 단일 XML-DSig 서명이 필요해요.".into()); }
    let sig_el = sigs[0];
    let signed_infos: Vec<&XmlElement> = sig_el.children_by_ns_local(NS_DSIG, "SignedInfo").collect();
    if signed_infos.len() != 1 { return Err("XML-DSig SignedInfo가 올바르지 않아요.".into()); }
    let signed_info = signed_infos[0];
    let sig_bytes = sig_el.children_by_ns_local(NS_DSIG, "SignatureValue").next()
        .and_then(|el| decode_base64_std_relaxed(&el.text_content()))
        .ok_or("SignatureValue가 올바르지 않아요.")?;

    let c14n_el = signed_info.children_by_ns_local(NS_DSIG, "CanonicalizationMethod").next()
        .filter(|el| el.attr("Algorithm") == Some(NS_EXC_C14N))
        .ok_or("지원하지 않는 CanonicalizationMethod예요.")?;
    let signed_info_inc = extract_inclusive_prefixes(c14n_el);

    let sig_alg = signed_info.children_by_ns_local(NS_DSIG, "SignatureMethod").next()
        .and_then(|el| el.attr("Algorithm")).unwrap_or("");
    if sig_alg != ALG_RSA_SHA256 && sig_alg != ALG_RSA_SHA1 { return Err("지원하지 않는 SignatureMethod예요.".into()); }

    let refs: Vec<&XmlElement> = signed_info.children_by_ns_local(NS_DSIG, "Reference").collect();
    if refs.len() != 1 || refs[0].attr("URI") != Some(format!("#{assertion_id}").as_str()) {
        return Err("XML-DSig Reference URI가 Assertion ID와 일치하지 않아요.".into());
    }
    let reference = refs[0];
    let transforms_el = reference.children_by_ns_local(NS_DSIG, "Transforms").next().ok_or("Reference Transforms가 없어요.")?;
    let (mut saw_enveloped, mut ref_inc) = (false, HashSet::new());
    for tr in transforms_el.children_by_ns_local(NS_DSIG, "Transform") {
        match tr.attr("Algorithm") {
            Some(ALG_ENVELOPED_SIG) => saw_enveloped = true,
            Some(NS_EXC_C14N) => ref_inc.extend(extract_inclusive_prefixes(tr)),
            _ => return Err("허용되지 않은 XML-DSig Transform이에요.".into()),
        }
    }
    if !saw_enveloped { return Err("enveloped-signature Transform이 없어요.".into()); }

    let digest_alg = reference.children_by_ns_local(NS_DSIG, "DigestMethod").next().and_then(|el| el.attr("Algorithm")).unwrap_or("");
    let expected_digest = reference.children_by_ns_local(NS_DSIG, "DigestValue").next()
        .and_then(|el| decode_base64_std_relaxed(&el.text_content())).ok_or("DigestValue가 올바르지 않아요.")?;
    let c14n_assertion = exclusive_c14n(assertion, parent_ns, Some(sig_el.node_id), &ref_inc);
    let actual_digest: Vec<u8> = match digest_alg {
        ALG_SHA256 => sha256(c14n_assertion.as_bytes()).to_vec(),
        ALG_SHA1 => sha1_digest(c14n_assertion.as_bytes()).to_vec(),
        _ => return Err("지원하지 않는 DigestMethod예요.".into()),
    };
    if !constant_time_eq(&actual_digest, &expected_digest) { return Err("SAML Assertion 다이제스트가 일치하지 않아요.".into()); }

    let sig_ns = overlay_ns(&overlay_ns(parent_ns, &assertion.ns_decls), &sig_el.ns_decls);
    let c14n_signed_info = exclusive_c14n(signed_info, &sig_ns, None, &signed_info_inc);
    let sig_ok = match sig_alg {
        ALG_RSA_SHA256 => rs256_verify(&idp_cert.rsa_n, &idp_cert.rsa_e, c14n_signed_info.as_bytes(), &sig_bytes),
        ALG_RSA_SHA1 => rs1_verify(&idp_cert.rsa_n, &idp_cert.rsa_e, c14n_signed_info.as_bytes(), &sig_bytes),
        _ => false,
    };
    if !sig_ok { return Err("SAML XML-DSig 서명 검증에 실패했어요.".into()); }
    Ok(())
}

fn overlay_ns(
    parent: &BTreeMap<Option<String>, String>,
    decls: &[(Option<String>, String)],
) -> BTreeMap<Option<String>, String> {
    let mut map = parent.clone();
    for (pfx, uri) in decls {
        if uri.is_empty() && pfx.is_none() {
            map.remove(&None);
        } else {
            map.insert(pfx.clone(), uri.clone());
        }
    }
    map
}

fn extract_inclusive_prefixes(el: &XmlElement) -> HashSet<String> {
    let mut out = HashSet::new();
    for child in el.child_elements() {
        if child.local == "InclusiveNamespaces" && child.namespace.as_deref() == Some(NS_EXC_C14N) {
            if let Some(list) = child.attr("PrefixList") {
                out.extend(list.split_whitespace().map(str::to_string));
            }
        }
    }
    out
}
