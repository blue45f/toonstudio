//! `creator-resources` 계약 정규화·권리 영수증(`parseResource`) 및 공용 검증 유틸리티.

use serde_json::{json, Value};
use std::collections::HashSet;

use super::creator_resources_locale::{normalize_isbn, strip_html_plain};
use crate::http_types::percent_encode_component;

pub(super) struct ProviderSpec {
    pub id: &'static str,
    pub label: &'static str,
    pub env_key: &'static str,
    pub source_hosts: &'static [&'static str],
    pub image_hosts: &'static [&'static str],
}

pub(super) const PROVIDERS: &[ProviderSpec] = &[
    ProviderSpec {
        id: "met",
        label: "The Met · 공개 미술 자료",
        env_key: "",
        source_hosts: &["www.metmuseum.org", "metmuseum.org"],
        image_hosts: &["images.metmuseum.org"],
    },
    ProviderSpec {
        id: "openlibrary",
        label: "Open Library · 글로벌 도서",
        env_key: "",
        source_hosts: &["openlibrary.org", "www.openlibrary.org"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "openbd",
        label: "openBD · 일본 서지",
        env_key: "",
        source_hosts: &["openbd.jp", "www.openbd.jp"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "kakao",
        label: "카카오 · 도서 검색",
        env_key: "KAKAO_REST_API_KEY",
        source_hosts: &["search.daum.net", "book.daum.net", "m.search.daum.net"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "bizinfo",
        label: "기업마당 · 지원사업",
        env_key: "BIZINFO_API_KEY",
        source_hosts: &["www.bizinfo.go.kr", "bizinfo.go.kr"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "aic",
        label: "시카고 미술관 · 공개 미술 자료",
        env_key: "",
        source_hosts: &["www.artic.edu", "artic.edu"],
        image_hosts: &["www.artic.edu"],
    },
    ProviderSpec {
        id: "cleveland",
        label: "클리블랜드 미술관 · 공개 미술 자료",
        env_key: "",
        source_hosts: &["www.clevelandart.org", "clevelandart.org"],
        image_hosts: &["openaccess-cdn.clevelandart.org"],
    },
    ProviderSpec {
        id: "googlebooks",
        label: "Google Books · 무료 글로벌 도서 API",
        env_key: "GOOGLE_BOOKS_API_KEY",
        source_hosts: &["books.google.com"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "polyhaven",
        label: "Poly Haven · 무료 CC0 3D·HDRI·텍스처",
        env_key: "",
        source_hosts: &["polyhaven.com", "www.polyhaven.com"],
        image_hosts: &["cdn.polyhaven.com"],
    },
    ProviderSpec {
        id: "ambientcg",
        label: "ambientCG · 무료 CC0 PBR·3D·HDRI",
        env_key: "",
        source_hosts: &["ambientcg.com", "www.ambientcg.com"],
        image_hosts: &["acg-media.struffelproductions.com"],
    },
    ProviderSpec {
        id: "nasa",
        label: "NASA Images · 우주·과학 이미지",
        env_key: "",
        source_hosts: &["images.nasa.gov"],
        image_hosts: &["images-assets.nasa.gov"],
    },
    ProviderSpec {
        id: "vam",
        label: "V&A · 패션·디자인·장식미술",
        env_key: "",
        source_hosts: &["collections.vam.ac.uk"],
        image_hosts: &["framemark.vam.ac.uk"],
    },
    ProviderSpec {
        id: "rijksmuseum",
        label: "Rijksmuseum · 미술·복식·장식",
        env_key: "",
        source_hosts: &["www.rijksmuseum.nl", "id.rijksmuseum.nl"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "googlefonts",
        label: "Google Fonts · 레터링·폰트",
        env_key: "GOOGLE_FONTS_API_KEY",
        source_hosts: &["fonts.google.com"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "gbif",
        label: "GBIF · 생물종·관찰 기록",
        env_key: "",
        source_hosts: &["www.gbif.org"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "musicbrainz",
        label: "MusicBrainz · 음악가 메타데이터",
        env_key: "",
        source_hosts: &["musicbrainz.org"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "internetarchive",
        label: "Internet Archive · 역사 자료",
        env_key: "",
        source_hosts: &["archive.org"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "metweather",
        label: "MET Norway · 날씨·빛 참고",
        env_key: "",
        source_hosts: &["api.met.no"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "kheritage",
        label: "국가유산청 · 국가유산 메타데이터",
        env_key: "",
        source_hosts: &["www.khs.go.kr", "khs.go.kr"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "neis",
        label: "NEIS · 학교 기본정보",
        env_key: "NEIS_API_KEY",
        source_hosts: &[
            "www.schoolinfo.go.kr",
            "schoolinfo.go.kr",
            "open.neis.go.kr",
        ],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "tourapi",
        label: "TourAPI · 국내 장소·관광",
        env_key: "TOUR_API_SERVICE_KEY",
        source_hosts: &[
            "korean.visitkorea.or.kr",
            "visitkorea.or.kr",
            "api.visitkorea.or.kr",
        ],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "korean",
        label: "표준국어대사전 · 대사·말투 연구",
        env_key: "KOREAN_DICTIONARY_API_KEY",
        source_hosts: &["stdict.korean.go.kr"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "smithsonian",
        label: "Smithsonian · 박물관·과학·문화유산",
        env_key: "SMITHSONIAN_API_KEY",
        source_hosts: &["www.si.edu", "si.edu"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "wikimedia",
        label: "Wikimedia · 백과 조회 관심 신호",
        env_key: "",
        source_hosts: &["ko.wikipedia.org"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "europeana",
        label: "Europeana · 유럽 문화유산 통합검색",
        env_key: "EUROPEANA_API_KEY",
        source_hosts: &["www.europeana.eu"],
        image_hosts: &[],
    },
    ProviderSpec {
        id: "dpla",
        label: "DPLA · 미국 문화유산 통합검색",
        env_key: "DPLA_API_KEY",
        source_hosts: &["dp.la", "www.dp.la"],
        image_hosts: &[],
    },
];

#[derive(Default)]
pub(super) struct ResourceDraft {
    pub id: String,
    pub provider: &'static str,
    pub title: String,
    pub creator: String,
    pub description: String,
    pub source_url: String,
    pub image_url: String,
    pub license: &'static str,
    pub credit: String,
    pub fetched_at: String,
    pub date_label: String,
    pub deadline: String,
    pub eligibility: String,
    pub isbn: String,
    pub rights_statement: String,
    pub terms_reviewed_at: String,
    pub block_import: bool,
    pub asset: Option<Value>,
    pub daily_views: Option<Vec<(String, u64)>>,
}

pub(super) struct SearchOutcome {
    pub provider: &'static str,
    pub status: &'static str,
    pub items: Vec<Value>,
    pub page: usize,
    pub has_more: bool,
    pub fetched_at: Option<String>,
    pub message: String,
    pub total: Option<u64>,
}

pub(super) fn find_spec(id: &str) -> Option<&'static ProviderSpec> {
    PROVIDERS.iter().find(|spec| spec.id == id)
}

pub(super) fn search_result_json(out: SearchOutcome) -> Value {
    let mut obj = json!({
        "provider": out.provider,
        "status": out.status,
        "items": out.items,
        "page": out.page,
        "hasMore": out.has_more,
        "fetchedAt": out.fetched_at,
        "message": out.message,
    });
    if let Some(total) = out.total {
        obj["total"] = json!(total);
    }
    obj
}

pub(super) fn build_resource(draft: ResourceDraft) -> Option<Value> {
    let spec = find_spec(draft.provider)?;
    let prefix = format!("{}:", draft.provider);
    if !draft.id.starts_with(&prefix)
        || draft.id.len() <= prefix.len()
        || draft.id.chars().count() > 180
    {
        return None;
    }
    let title: String = draft.title.trim().chars().take(300).collect();
    let source_url = valid_https_url(&draft.source_url, spec.source_hosts)?;
    if title.is_empty() || draft.fetched_at.is_empty() {
        return None;
    }
    let license = normalize_license(draft.provider, draft.license);
    let image_url = if license == "CC0" || license == "reference-only" {
        valid_https_url(&draft.image_url, spec.image_hosts).unwrap_or_default()
    } else {
        String::new()
    };
    let license_url = match license {
        "CC0" => "https://creativecommons.org/publicdomain/zero/1.0/",
        "CC-BY-4.0" => "https://creativecommons.org/licenses/by/4.0/",
        "reference-only" => match draft.provider {
            "nasa" => "https://www.nasa.gov/nasa-brand-center/images-and-media/",
            "vam" => "https://www.vam.ac.uk/info/va-websites-terms-conditions",
            "rijksmuseum" => "https://data.rijksmuseum.nl/policy",
            _ => "",
        },
        "book-promotion" => "https://openbd.jp/terms/",
        _ => "",
    };
    let import_permission = if draft.block_import {
        "blocked"
    } else if license == "CC0" {
        "direct"
    } else if license == "reference-only" {
        "reference-only"
    } else {
        "metadata-only"
    };
    let rights_stmt = if !draft.rights_statement.trim().is_empty() {
        draft.rights_statement.trim().chars().take(500).collect()
    } else {
        match license {
            "CC0" => "CC0 공개 이용 표시 확인 · 초상권·상표권 등 별도 권리 확인",
            "CC-BY-4.0" => "CC BY 4.0 · 출처표시 필요",
            "reference-only" => "레퍼런스 전용 · 원본 반입 전 개별 권리 확인",
            _ => "메타데이터·원문 링크 전용",
        }
        .to_string()
    };
    let creator: String = draft.creator.trim().chars().take(300).collect();
    let credit: String = draft.credit.trim().chars().take(500).collect();
    let original_id = draft.id[prefix.len()..].to_string();
    let mut provenance = json!({
        "provider": draft.provider,
        "originalId": original_id,
        "sourceUrl": source_url,
        "title": title,
        "creator": creator,
        "license": license,
        "rightsStatement": rights_stmt,
        "attribution": if credit.is_empty() { spec.label } else { credit.as_str() },
        "fetchedAt": draft.fetched_at,
        "importPermission": import_permission,
        "modified": false,
    });
    if valid_date_only(&draft.terms_reviewed_at).is_some() {
        provenance["termsReviewedAt"] = json!(draft.terms_reviewed_at);
    }
    let mut obj = json!({
        "id": draft.id,
        "provider": draft.provider,
        "title": title,
        "sourceUrl": source_url,
        "fetchedAt": draft.fetched_at,
        "license": license,
        "licenseUrl": license_url,
        "creator": creator,
        "description": draft.description.trim().chars().take(1200).collect::<String>(),
        "credit": credit,
        "provenance": provenance,
        "dateLabel": draft.date_label.trim().chars().take(100).collect::<String>(),
        "eligibility": draft.eligibility.trim().chars().take(300).collect::<String>(),
        "isbn": draft.isbn.trim().chars().take(100).collect::<String>(),
    });
    if !image_url.is_empty() {
        obj["imageUrl"] = json!(image_url);
    }
    if let Some(dl) = valid_date_only(&draft.deadline) {
        obj["deadline"] = json!(dl);
    }
    if let Some(asset) = draft.asset {
        obj["asset"] = asset;
    }
    if let Some(views) = draft.daily_views {
        if !views.is_empty() && views.len() <= 366 {
            let dv: Vec<Value> = views
                .into_iter()
                .map(|(date, count)| json!({ "date": date, "views": count }))
                .collect();
            obj["dailyViews"] = Value::Array(dv);
        }
    }
    Some(obj)
}

fn normalize_license(provider: &str, requested: &'static str) -> &'static str {
    if requested == "CC0"
        && matches!(
            provider,
            "met" | "aic" | "cleveland" | "polyhaven" | "ambientcg" | "rijksmuseum"
        )
    {
        "CC0"
    } else if requested == "CC-BY-4.0" && provider == "metweather" {
        "CC-BY-4.0"
    } else if requested == "reference-only" && matches!(provider, "nasa" | "vam" | "rijksmuseum") {
        "reference-only"
    } else if requested == "book-promotion" && provider == "openbd" {
        "book-promotion"
    } else {
        "metadata-only"
    }
}

pub(super) fn valid_https_url(raw: &str, hosts: &[&str]) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.chars().any(|c| matches!(c, '\r' | '\n' | '\t'))
    {
        return None;
    }
    let rest = trimmed.strip_prefix("https://")?;
    let host_port = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host_port.is_empty() || host_port.contains('@') {
        return None;
    }
    let host = match host_port.split_once(':') {
        Some((h, "443")) => h,
        Some(_) => return None,
        None => host_port,
    };
    if !hosts.is_empty() && !hosts.contains(&host) {
        return None;
    }
    Some(trimmed.to_string())
}

pub(super) fn valid_date_only(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.len() != 10 {
        return None;
    }
    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let y: i32 = s[0..4].parse().ok()?;
    let m: u32 = s[5..7].parse().ok()?;
    let d: u32 = s[8..10].parse().ok()?;
    let max_d = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 {
                29
            } else {
                28
            }
        }
        _ => return None,
    };
    if (1..=max_d).contains(&d) {
        Some(s.to_string())
    } else {
        None
    }
}

pub(super) fn encode_params(params: &[(&str, &str)]) -> String {
    params
        .iter()
        .map(|(k, v)| {
            format!(
                "{}={}",
                percent_encode_component(k),
                percent_encode_component(v)
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}

pub(super) fn text_of(v: Option<&Value>, max: usize) -> String {
    v.and_then(|x| x.as_str())
        .map(|s| s.chars().take(max).collect::<String>().trim().to_string())
        .unwrap_or_default()
}

pub(super) fn plain(v: Option<&Value>, max: usize) -> String {
    let raw = text_of(v, 20_000);
    if raw.is_empty() {
        String::new()
    } else {
        strip_html_plain(&raw, max)
    }
}

pub(super) fn json_u64(v: Option<&Value>) -> Option<u64> {
    v.and_then(|x| x.as_u64())
}

pub(super) fn dedup_items(items: Vec<Value>) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
            if seen.insert(id.to_string()) {
                out.push(item);
            }
        }
    }
    out
}

pub(super) fn parse_deadline(period: &str) -> String {
    let clean: String = period.trim().chars().take(100).collect();
    let Some((left, right)) = clean.split_once('~') else {
        return String::new();
    };
    let normalize_d = |s: &str| -> Option<String> {
        let digits: String = s.trim().chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.len() != 8 {
            return None;
        }
        valid_date_only(&format!(
            "{}-{}-{}",
            &digits[0..4],
            &digits[4..6],
            &digits[6..8]
        ))
    };
    match (normalize_d(left), normalize_d(right)) {
        (Some(start), Some(end)) if start <= end => end,
        _ => String::new(),
    }
}

pub(super) fn clean_isbn(raw: &str) -> String {
    normalize_isbn(raw)
}
