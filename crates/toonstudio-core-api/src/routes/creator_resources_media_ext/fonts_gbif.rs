#![forbid(unsafe_code)]
//! `creator-resources` 확장 미디어 제공처: Google Fonts 및 GBIF 검색 어댑터.

use serde_json::Value;

use crate::http_types::percent_encode_component;
use crate::routes::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use crate::routes::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json,
    ResourceDraft, SearchOutcome,
};
use crate::routes::creator_resources_locale::resolve_gbif_species_alias;

fn font_alias(t: &str) -> &str {
    match t {
        "한글" | "한국어" => "korean",
        "고딕" | "산세리프" => "sans-serif",
        "명조" => "serif",
        "손글씨" | "필기" => "handwriting",
        "장식" => "display",
        "고정폭" => "monospace",
        "나눔" => "nanum",
        "노토" => "noto",
        "주아" => "jua",
        "개구" => "gaegu",
        "도현" => "do hyeon",
        "송명" => "song myung",
        "검은고딕" => "black han sans",
        _ => t,
    }
}

pub(super) fn search_google_fonts(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("sort", "popularity"),
        ("capability", "WOFF2"),
        (
            "fields",
            "kind,items(family,variants,subsets,version,lastModified,category)",
        ),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://www.googleapis.com/webfonts/v1/webfonts?{qs}"),
        &[("X-Goog-Api-Key", key)],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let terms: Vec<String> = query
        .trim()
        .to_lowercase()
        .split_whitespace()
        .flat_map(|t| font_alias(t).split_whitespace())
        .map(str::to_string)
        .collect();
    let matched: Vec<&Value> = root
        .get("items")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[])
        .iter()
        .filter(|it| {
            let mut hay = vec![plain(it.get("family"), 200), plain(it.get("category"), 40)];
            if let Some(a) = it.get("variants").and_then(|v| v.as_array()) {
                hay.extend(a.iter().map(|x| plain(Some(x), 40)));
            }
            if let Some(a) = it.get("subsets").and_then(|v| v.as_array()) {
                hay.extend(a.iter().map(|x| plain(Some(x), 40)));
            }
            let s = hay.join(" ").to_ascii_lowercase();
            terms.iter().all(|t| s.contains(t))
        })
        .collect();
    let total = matched.len() as u64;
    let off = (page - 1) * PAGE_SIZE;
    let slice_len = matched.len().saturating_sub(off).min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in matched.into_iter().skip(off).take(PAGE_SIZE) {
        let family = plain(item.get("family"), 200);
        let cat = plain(item.get("category"), 40);
        let cat_label = match cat.as_str() {
            "sans-serif" => "고딕·산세리프",
            "serif" => "명조·세리프",
            "display" => "타이틀·장식",
            "handwriting" => "손글씨",
            "monospace" => "고정폭",
            _ => continue,
        };
        let slug: String = family
            .to_ascii_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect::<String>()
            .trim_matches('-')
            .to_string();
        if family.is_empty() || slug.is_empty() {
            continue;
        }
        let variants: Vec<String> = item
            .get("variants")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 40);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(24)
                    .collect()
            })
            .unwrap_or_default();
        let subsets: Vec<String> = item
            .get("subsets")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 40);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(24)
                    .collect()
            })
            .unwrap_or_default();
        let ver = plain(item.get("version"), 40);
        let desc = [
            if subsets.iter().any(|s| s == "korean") {
                "한글 지원".into()
            } else {
                "한글 미확인".into()
            },
            if variants.is_empty() {
                String::new()
            } else {
                format!("굵기·스타일 {}", variants.join(", "))
            },
            if subsets.is_empty() {
                String::new()
            } else {
                format!("문자 범위 {}", subsets.join(", "))
            },
            if ver.is_empty() {
                String::new()
            } else {
                format!("버전 {ver}")
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("googlefonts:{slug}"),
            provider: "googlefonts",
            title: family.clone(),
            creator: cat_label.into(),
            description: desc,
            source_url: format!(
                "https://fonts.google.com/specimen/{}",
                percent_encode_component(&family).replace("%20", "+")
            ),
            credit: "Google Fonts directory metadata · 개별 폰트 라이선스 원문 확인".into(),
            date_label: plain(item.get("lastModified"), 20),
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "googlefonts", status: if items.len() < slice_len { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Google Fonts 디렉토리의 한글 지원·스타일 메타데이터예요. 실제 폰트 파일 재배포·상업 사용 범위는 각 폰트의 OFL/Apache 등 원문 라이선스를 확인하세요.".into(),
    }))
}

pub(super) fn search_gbif(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let species = resolve_gbif_species_alias(query).unwrap_or_else(|| query.trim());
    let (val, m_at) = client.fetch(
        &format!(
            "https://api.gbif.org/v1/species/match?{}",
            encode_params(&[("name", species)])
        ),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(m_root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    if m_root.get("matchType").and_then(|v| v.as_str()) == Some("NONE") {
        return Ok(search_result_json(SearchOutcome {
            provider: "gbif", status: "ready", items: Vec::new(), page, has_more: false, fetched_at: Some(m_at), total: Some(0),
            message: "GBIF 분류군에서 일치하는 이름을 찾지 못했어요. 영문 일반명이나 학명을 입력해 보세요.".into(),
        }));
    }
    let taxon = json_u64(m_root.get("usageKey")).ok_or(UpstreamErr::Other("schema"))?;
    let qs = encode_params(&[
        ("taxon_key", &taxon.to_string()),
        ("media_type", "StillImage"),
        ("license", "CC0_1_0"),
        ("limit", "12"),
        ("offset", &((page - 1) * PAGE_SIZE).to_string()),
    ]);
    let (oval, fetched_at) = client.fetch(
        &format!("https://api.gbif.org/v1/occurrence/search?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(oroot) = oval else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(oroot.get("count")).unwrap_or(0);
    let rows = oroot
        .get("results")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let Some(key) = json_u64(item.get("key")).filter(|&n| n > 0) else {
            continue;
        };
        let sci = plain(item.get("scientificName"), 300);
        if sci.is_empty() {
            continue;
        }
        let media = item
            .get("media")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first());
        let common = plain(item.get("vernacularName"), 240);
        let creator = {
            let c = plain(media.and_then(|m| m.get("creator")), 240);
            if c.is_empty() {
                plain(media.and_then(|m| m.get("rightsHolder")), 240)
            } else {
                c
            }
        };
        let place = ["locality", "stateProvince", "country"]
            .iter()
            .map(|k| plain(item.get(*k), 180))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        let tax = ["family", "genus", "taxonRank"]
            .iter()
            .map(|k| plain(item.get(*k), 120))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        let desc = [
            if !common.is_empty() && common != sci {
                format!("일반명 {common}")
            } else {
                String::new()
            },
            tax,
            if !place.is_empty() {
                format!("관찰 위치 {place}")
            } else {
                String::new()
            },
            {
                let d = plain(item.get("eventDate"), 40);
                if d.is_empty() {
                    String::new()
                } else {
                    format!("관찰일 {d}")
                }
            },
            {
                let l = plain(item.get("license"), 300);
                if l.is_empty() {
                    String::new()
                } else {
                    format!("레코드 권리 {l}")
                }
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let title = if !common.is_empty() && common != sci {
            format!("{common} · {sci}")
        } else {
            sci
        };
        let mut dlabel = plain(item.get("eventDate"), 10);
        if dlabel.is_empty() {
            dlabel = item
                .get("year")
                .and_then(|v| v.as_u64())
                .map(|n| n.to_string())
                .unwrap_or_default();
        }
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("gbif:{key}"),
            provider: "gbif",
            title,
            creator: creator.clone(),
            description: desc,
            source_url: format!("https://www.gbif.org/occurrence/{key}"),
            credit: if creator.is_empty() {
                "GBIF occurrence".into()
            } else {
                format!("GBIF occurrence · {creator}")
            },
            date_label: dlabel,
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "gbif", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "GBIF의 생물종·관찰 메타데이터와 출처예요. 미디어 파일을 직접 반입하지 않으며 원문 링크에서 촬영자·권리 표시를 확인하세요.".into(),
    }))
}
