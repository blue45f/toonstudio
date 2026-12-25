#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 한글 초성·유의어 검색 필터 및 관련도 점수 계산기.

use std::collections::HashSet;

use super::catalog_cursor::{CatalogListQuery, MAX_RELEVANCE_SCORE};
use super::types::ResourceReleaseRecord;

const CHOSEONG_TABLE: [char; 19] = [
    'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ',
    'ㅌ', 'ㅍ', 'ㅎ',
];

const SYNONYM_CLUSTERS: &[&[&str]] = &[
    &["g펜", "g-pen", "gpen", "펜선", "선화", "잉크", "필압", "lineart", "inking", "pen"],
    &["로판", "로맨스판타지", "황실", "귀족", "궁전", "살롱", "티타임", "엔틱", "rofan", "imperial", "palace", "antique"],
    &["레이스", "프릴", "리본", "드레스", "장식", "lace", "frill", "frills", "ribbon", "dress"],
    &["집중선", "속도선", "효과선", "액션", "타격감", "speedline", "speedlines", "focusline", "action"],
    &["배경", "3d배경", "환경", "풍경", "씬", "background", "environment", "scene", "stage"],
    &["교실", "학교", "학원", "학원물", "청춘", "등굣길", "classroom", "school", "academy"],
    &["사이버펑크", "네온", "미래", "골목", "비", "야경", "cyberpunk", "neon", "alley", "rainy", "night"],
    &["한옥", "조선", "사극", "동양풍", "전통", "사랑채", "기왓장", "hanok", "joseon", "traditional", "oriental"],
    &["수묵", "수묵화", "먹선", "동양화", "수채화", "번짐", "무협", "ink-wash", "sumi", "watercolor"],
    &["반짝이", "보케", "파티클", "스파클", "빛망울", "감정", "sparkle", "sparkles", "bokeh", "particle"],
    &["팔레트", "색상표", "컬러셋", "배색", "파스텔", "palette", "colors", "swatch", "pastel"],
    &["필터", "보정", "색감", "무드", "시네마틱", "골든아워", "filter", "grading", "lut", "cinematic"],
    &["소품", "오브젝트", "오브제", "가구", "아이템", "3d소품", "prop", "props", "object", "3d-asset"],
    &["말풍선", "식자", "대사", "효과음", "타이포", "레터링", "speech-bubble", "balloon", "lettering", "sfx"],
    &["브러시", "브러쉬", "붓", "펜", "패턴", "brush", "brushes", "stroke"],
    &["재질", "텍스처", "질감", "머티리얼", "노멀", "pbr", "texture", "material", "surface"],
];

pub fn extract_choseong(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        let cp = ch as u32;
        if (0xac00..=0xd7a3).contains(&cp) {
            let idx = ((cp - 0xac00) / 588) as usize;
            out.push(CHOSEONG_TABLE[idx]);
        } else {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
        }
    }
    out
}

fn is_choseong_query(token: &str) -> bool {
    let trimmed = token.trim();
    trimmed.chars().count() >= 2 && trimmed.chars().all(|c| ('ㄱ'..='ㅎ').contains(&c))
}

fn expand_synonyms(raw: &str) -> Vec<String> {
    let token = raw.trim().to_lowercase();
    if token.is_empty() {
        return Vec::new();
    }
    let compact: String = token
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '_' && *c != '-')
        .collect();
    let mut set = Vec::new();
    let mut seen = HashSet::new();
    if seen.insert(token.clone()) {
        set.push(token.clone());
    }
    if !compact.is_empty() && seen.insert(compact.clone()) {
        set.push(compact.clone());
    }
    for cluster in SYNONYM_CLUSTERS {
        let hit = cluster.iter().any(|entry| {
            let norm = entry.to_lowercase();
            let comp: String = norm
                .chars()
                .filter(|c| !c.is_whitespace() && *c != '_' && *c != '-')
                .collect();
            norm == token || comp == compact
        });
        if hit {
            for entry in *cluster {
                let norm = entry.to_lowercase();
                if seen.insert(norm.clone()) {
                    set.push(norm);
                }
            }
        }
    }
    set
}

fn parse_search_tokens(raw: &str) -> (String, Vec<String>, Vec<String>) {
    let cleaned: String = raw.trim().to_lowercase().chars().take(120).collect();
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    for part in cleaned.split_whitespace() {
        if (part.starts_with('-') || part.starts_with('!')) && part.len() > 1 {
            let term = part[1..].trim_start_matches('#').trim();
            if !term.is_empty() {
                exclude.push(term.to_string());
            }
            continue;
        }
        let pos = part.trim_start_matches(['+', '#']).trim();
        if !pos.is_empty() {
            include.push(pos.to_string());
        }
    }
    let phrase = include.join(" ");
    (phrase, include, exclude)
}

pub fn matches_search_query(rec: &ResourceReleaseRecord, publisher_name: &str, raw: &str) -> bool {
    let (_, include, exclude) = parse_search_tokens(raw);
    if include.is_empty() && exclude.is_empty() {
        return true;
    }
    let name = rec.name.to_lowercase();
    let desc = rec.description.to_lowercase();
    let pkg = rec.package_id.to_lowercase();
    let pub_name = publisher_name.to_lowercase();
    let tags: Vec<String> = rec.tags.iter().map(|t| t.to_lowercase()).collect();
    let combined = format!("{name} {desc} {pkg} {pub_name} {}", tags.join(" "));
    let choseong = extract_choseong(&format!("{} {}", rec.name, rec.tags.join(" ")));

    for ex in &exclude {
        if expand_synonyms(ex).iter().any(|s| combined.contains(s)) {
            return false;
        }
        if is_choseong_query(ex) && choseong.contains(ex.as_str()) {
            return false;
        }
    }
    for tok in &include {
        if combined.contains(tok.as_str()) {
            continue;
        }
        if is_choseong_query(tok) {
            if choseong.contains(tok.as_str()) {
                continue;
            }
            let cluster_hit = SYNONYM_CLUSTERS.iter().any(|cluster| {
                cluster.iter().any(|e| extract_choseong(e).contains(tok.as_str()))
                    && cluster.iter().any(|e| combined.contains(&e.to_lowercase()))
            });
            if cluster_hit {
                continue;
            }
            return false;
        }
        if expand_synonyms(tok).iter().any(|syn| combined.contains(syn)) {
            continue;
        }
        return false;
    }
    true
}

pub fn compute_relevance_score(rec: &ResourceReleaseRecord, raw: &str) -> i64 {
    let (phrase, include, _) = parse_search_tokens(raw);
    let needle = if phrase.is_empty() {
        raw.trim().to_lowercase()
    } else {
        phrase
    };
    if needle.is_empty() {
        return 0;
    }
    let name = rec.name.to_lowercase();
    let desc = rec.description.to_lowercase();
    let pkg = rec.package_id.to_lowercase();
    let tags: Vec<String> = rec.tags.iter().map(|t| t.to_lowercase()).collect();
    let choseong = extract_choseong(&format!("{} {}", rec.name, rec.tags.join(" ")));
    let mut score = 0i64;
    if name == needle {
        score += 1200;
    }
    if pkg == needle {
        score += 1000;
    }
    if tags.iter().any(|t| t == &needle) {
        score += 800;
    }
    if name.starts_with(&needle) {
        score += 600;
    }
    if pkg.starts_with(&needle) {
        score += 500;
    }
    if name.contains(&needle) {
        score += 400;
    }
    if pkg.contains(&needle) {
        score += 300;
    }
    if desc.contains(&needle) {
        score += 160;
    }
    if tags.iter().any(|t| t.contains(&needle)) {
        score += 80;
    }
    for tok in &include {
        if name.contains(tok.as_str()) {
            score += 220;
        } else if tags.iter().any(|t| t == tok) {
            score += 200;
        } else if tags.iter().any(|t| t.contains(tok.as_str())) {
            score += 140;
        } else if pkg.contains(tok.as_str()) {
            score += 120;
        } else if desc.contains(tok.as_str()) {
            score += 70;
        } else if is_choseong_query(tok) && choseong.contains(tok.as_str()) {
            score += 180;
        } else {
            let syns: Vec<String> = expand_synonyms(tok)
                .into_iter()
                .filter(|s| s != tok)
                .collect();
            if syns
                .iter()
                .any(|s| name.contains(s) || tags.iter().any(|t| t.contains(s)))
            {
                score += 190;
            } else if syns.iter().any(|s| desc.contains(s) || pkg.contains(s)) {
                score += 85;
            }
        }
    }
    score.min(MAX_RELEVANCE_SCORE)
}

pub fn matches_license_filter(record_license: &str, filter_license: &str) -> bool {
    if record_license == filter_license {
        return true;
    }
    matches!(
        (record_license, filter_license),
        ("toonstudio-standard", "toonspectrum-standard")
            | ("toonspectrum-standard", "toonstudio-standard")
    )
}

pub fn matches_facets(rec: &ResourceReleaseRecord, query: &CatalogListQuery, pub_name: &str) -> bool {
    if let Some(ref k) = query.kind {
        if &rec.kind != k {
            return false;
        }
    }
    if let Some(ref l) = query.license {
        if !matches_license_filter(&rec.license, l) {
            return false;
        }
    }
    if let Some(ai) = query.contains_ai {
        if rec.contains_ai != ai {
            return false;
        }
    }
    if let Some(ref eng) = query.engine {
        if !rec.engines.iter().any(|e| e == eng) {
            return false;
        }
    }
    if let Some(commercial) = query.commercial {
        if (rec.license != "cc-by-nc-4.0") != commercial {
            return false;
        }
    }
    if let Some(ref orig) = query.origin {
        if &rec.provenance_origin != orig {
            return false;
        }
    }
    if let Some(ref t) = query.tag {
        let t_low = t.to_lowercase();
        if !rec.tags.iter().any(|tag| tag.to_lowercase() == t_low) {
            return false;
        }
    }
    if let Some(ref search) = query.search {
        if !matches_search_query(rec, pub_name, search) {
            return false;
        }
    }
    true
}
