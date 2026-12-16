//! `creator-resources` 미술·3D·참고 이미지 제공처 (`met`, `aic`, `cleveland`, `polyhaven`, `ambientcg`, `nasa`, `vam`, `rijksmuseum`).

use serde_json::{json, Value};

use super::creator_resources::{
    MetSearchFilters, UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE,
};
use super::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json, text_of,
    valid_https_url, ResourceDraft, SearchOutcome,
};
use crate::crypto::format_iso8601_utc;

const POLY_AMBIENT_KW: &[(&str, &str)] = &[
    ("건축", "architecture"),
    ("건물", "building"),
    ("거리", "street"),
    ("도시", "city"),
    ("방", "room"),
    ("가구", "furniture"),
    ("의자", "chair"),
    ("탁자", "table"),
    ("나무", "wood"),
    ("돌", "stone"),
    ("금속", "metal"),
    ("벽", "wall"),
    ("바닥", "floor"),
    ("하늘", "sky"),
    ("해변", "beach"),
    ("바다", "sea"),
    ("숲", "forest"),
    ("산", "mountain"),
    ("공장", "industrial"),
    ("자동차", "car"),
    ("천", "fabric"),
    ("가죽", "leather"),
    ("흙", "ground"),
    ("잔디", "grass"),
    ("벽돌", "brick"),
];

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    if host == "api.polyhaven.com" && path == "/assets" {
        return val.as_object().is_some_and(|m| {
            m.iter().all(|(k, v)| {
                !k.is_empty()
                    && k.len() <= 160
                    && k.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                    && v.is_object()
            })
        });
    }
    if host == "api.openbd.jp" {
        return val.is_array();
    }
    let Some(obj) = val.as_object() else {
        return false;
    };
    match (host, path) {
        ("collectionapi.metmuseum.org", p) if p.ends_with("/search") => {
            json_u64(obj.get("total")).is_some()
                && obj
                    .get("objectIDs")
                    .is_some_and(|v| v.is_null() || v.is_array())
        }
        ("collectionapi.metmuseum.org", p) if p.contains("/objects/") => {
            json_u64(obj.get("objectID")).is_some()
                && obj
                    .get("isPublicDomain")
                    .and_then(|v| v.as_bool())
                    .is_some()
        }
        ("api.artic.edu", _) => {
            obj.get("data").is_some_and(|v| v.is_array())
                && json_u64(obj.get("pagination").and_then(|p| p.get("total"))).is_some()
        }
        ("openaccess-api.clevelandart.org", _) => {
            obj.get("data").is_some_and(|v| v.is_array())
                && json_u64(obj.get("info").and_then(|p| p.get("total"))).is_some()
        }
        _ => {
            super::creator_resources_visual_ext::valid_json_shape(host, path, val)
                || super::creator_resources_books_ref::valid_json_shape(host, path, val)
        }
    }
}

pub(super) fn search(
    provider: &'static str,
    query: &str,
    page: usize,
    key: &str,
    met_filters: Option<&MetSearchFilters>,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    match provider {
        "met" => search_met(
            query,
            page,
            met_filters.cloned().unwrap_or_default(),
            client,
        ),
        "aic" | "cleveland" => search_open_art(provider, query, page, client),
        "polyhaven" => search_polyhaven(query, page, client),
        "ambientcg" | "nasa" | "vam" | "rijksmuseum" => {
            super::creator_resources_visual_ext::search(provider, query, page, client)
        }
        _ => super::creator_resources_books_ref::search(provider, query, page, key, client),
    }
}

fn search_met(
    query: &str,
    page: usize,
    f: MetSearchFilters,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let offset = ((page - 1) * PAGE_SIZE).to_string();
    let mut params = vec![
        ("q", query),
        ("hasImages", "true"),
        ("offset", &offset),
        ("limit", "12"),
    ];
    if f.field == "title" {
        params.push(("title", "true"));
    } else if f.field == "tags" {
        params.push(("tags", "true"));
    } else if f.field == "artistCulture" {
        params.push(("artistOrCulture", "true"));
    }
    if !f.department_id.is_empty() {
        params.push(("departmentId", &f.department_id));
    }
    if !f.medium.is_empty() {
        params.push(("medium", &f.medium));
    }
    if !f.geo_location.is_empty() {
        params.push(("geoLocation", &f.geo_location));
    }
    let (bs, es);
    if let (Some(b), Some(e)) = (f.date_begin, f.date_end) {
        bs = b.to_string();
        es = e.to_string();
        params.push(("dateBegin", &bs));
        params.push(("dateEnd", &es));
    }
    if f.is_highlight {
        params.push(("isHighlight", "true"));
    }
    let url = format!(
        "https://collectionapi.metmuseum.org/public/collection/v1.1/search?{}",
        encode_params(&params)
    );
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("total")).unwrap_or(0);
    let mut ids = Vec::new();
    if let Some(arr) = root.get("objectIDs").and_then(|v| v.as_array()) {
        for v in arr {
            if let Some(id) = v.as_u64().filter(|&n| n > 0 && n < 1_000_000_000) {
                if !ids.contains(&id) {
                    ids.push(id);
                }
                if ids.len() >= PAGE_SIZE {
                    break;
                }
            }
        }
    }
    if total > ((page - 1) * PAGE_SIZE) as u64 && ids.is_empty() {
        return Err(UpstreamErr::Other("upstream_schema"));
    }
    let (mut items, mut failed) = (Vec::new(), 0usize);
    for id in &ids {
        let obj_url =
            format!("https://collectionapi.metmuseum.org/public/collection/v1/objects/{id}");
        let Ok((UpstreamVal::Json(item), det_at)) = client.fetch(&obj_url, &[], UpstreamBody::Json)
        else {
            failed += 1;
            continue;
        };
        if item.get("objectID").and_then(|v| v.as_u64()) != Some(*id)
            || item.get("isPublicDomain").and_then(|v| v.as_bool()) != Some(true)
            || !text_of(item.get("rightsAndReproduction"), 100).is_empty()
        {
            continue;
        }
        let Some(img) = valid_https_url(
            &text_of(item.get("primaryImageSmall"), 2048),
            &["images.metmuseum.org"],
        ) else {
            continue;
        };
        let desc = ["culture", "period", "dynasty", "objectName", "medium"]
            .iter()
            .map(|k| plain(item.get(*k), 300))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        let tags: Vec<String> = item
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| {
                        let s = plain(t.get("term"), 80);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(24)
                    .collect()
            })
            .unwrap_or_default();
        let add_imgs: Vec<String> = item
            .get("additionalImages")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|u| {
                        valid_https_url(u.as_str().unwrap_or(""), &["images.metmuseum.org"])
                    })
                    .take(8)
                    .collect()
            })
            .unwrap_or_default();
        let mut asset = json!({
            "objectName": text_of(item.get("objectName"), 200), "department": text_of(item.get("department"), 240),
            "culture": text_of(item.get("culture"), 240), "period": text_of(item.get("period"), 240),
            "dynasty": text_of(item.get("dynasty"), 240), "medium": text_of(item.get("medium"), 800),
            "dimensions": text_of(item.get("dimensions"), 1200), "classification": text_of(item.get("classification"), 240),
            "country": text_of(item.get("country"), 240), "isHighlight": item.get("isHighlight").and_then(|v| v.as_bool()) == Some(true),
            "tags": tags, "additionalImageUrls": add_imgs,
        });
        if let Some(y) = item
            .get("objectBeginDate")
            .and_then(|v| v.as_i64())
            .filter(|y| (-10000..=3000).contains(y))
        {
            asset["objectBeginDate"] = json!(y);
        }
        if let Some(y) = item
            .get("objectEndDate")
            .and_then(|v| v.as_i64())
            .filter(|y| (-10000..=3000).contains(y))
        {
            asset["objectEndDate"] = json!(y);
        }
        if let Some(orig) = valid_https_url(
            &text_of(item.get("primaryImage"), 2048),
            &["images.metmuseum.org"],
        ) {
            asset["originalImageUrl"] = json!(orig);
        }
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("met:{id}"),
            provider: "met",
            title: text_of(item.get("title"), 300),
            creator: text_of(item.get("artistDisplayName"), 300),
            source_url: text_of(item.get("objectURL"), 2048),
            image_url: img,
            description: desc,
            license: "CC0",
            credit: text_of(item.get("creditLine"), 500),
            date_label: text_of(item.get("objectDate"), 100),
            fetched_at: det_at,
            asset: Some(asset),
            ..Default::default()
        }) {
            items.push(res);
        }
    }
    let status = if !ids.is_empty() && failed == ids.len() {
        "unavailable"
    } else if failed > 0 {
        "partial"
    } else {
        "ready"
    };
    let msg = if failed > 0 {
        "일부 작품의 공개 이용 조건이나 상세 정보를 확인하지 못했어요. 검증된 결과만 표시해요."
    } else {
        "검색 후보 중 공개 도메인, CC0 표시와 안전한 미리보기가 확인된 작품만 표시해요."
    };
    Ok(search_result_json(SearchOutcome {
        provider: "met",
        status,
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: msg.into(),
    }))
}

fn search_open_art(
    provider: &'static str,
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let url = if provider == "aic" {
        let fields = "id,title,artist_display,date_display,medium_display,credit_line,is_public_domain,copyright_notice,image_id,place_of_origin,artwork_type_title";
        format!("https://api.artic.edu/api/v1/artworks/search?{}&query%5Bterm%5D%5Bis_public_domain%5D=true",
            encode_params(&[("q", query), ("limit", "12"), ("fields", fields), ("page", &page.to_string())]))
    } else {
        let fields = "id,title,url,creators,creation_date,technique,culture,type,creditline,share_license_status,copyright,images";
        format!(
            "https://openaccess-api.clevelandart.org/api/artworks/?{}&cc0=&has_image=1",
            encode_params(&[
                ("q", query),
                ("limit", "12"),
                ("fields", fields),
                ("skip", &((page - 1) * PAGE_SIZE).to_string())
            ])
        )
    };
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(if provider == "aic" {
        root.get("pagination").and_then(|p| p.get("total"))
    } else {
        root.get("info").and_then(|i| i.get("total"))
    })
    .unwrap_or(0);
    let rows = root
        .get("data")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    if total > ((page - 1) * PAGE_SIZE) as u64 && cap == 0 {
        return Err(UpstreamErr::Other("upstream_schema"));
    }
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let Some(id) = json_u64(item.get("id")).filter(|&n| n > 0) else {
            continue;
        };
        let res = if provider == "aic" {
            let img_id = text_of(item.get("image_id"), 100);
            if item.get("is_public_domain").and_then(|v| v.as_bool()) != Some(true)
                || !text_of(item.get("copyright_notice"), 100).is_empty()
                || !(8..=100).contains(&img_id.len())
                || !img_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            {
                continue;
            }
            build_resource(ResourceDraft {
                id: format!("aic:{id}"),
                provider: "aic",
                title: plain(item.get("title"), 300),
                source_url: format!("https://www.artic.edu/artworks/{id}"),
                image_url: format!("https://www.artic.edu/iiif/2/{img_id}/full/843,/0/default.jpg"),
                creator: plain(item.get("artist_display"), 300),
                date_label: plain(item.get("date_display"), 100),
                credit: plain(item.get("credit_line"), 500),
                description: ["place_of_origin", "artwork_type_title", "medium_display"]
                    .iter()
                    .map(|k| plain(item.get(*k), 300))
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · "),
                license: "CC0",
                fetched_at: fetched_at.clone(),
                ..Default::default()
            })
        } else {
            if item.get("share_license_status").and_then(|v| v.as_str()) != Some("CC0")
                || !text_of(item.get("copyright"), 100).is_empty()
            {
                continue;
            }
            let Some(img) = valid_https_url(
                &text_of(
                    item.get("images")
                        .and_then(|i| i.get("web"))
                        .and_then(|w| w.get("url")),
                    2048,
                ),
                &["openaccess-cdn.clevelandart.org"],
            ) else {
                continue;
            };
            let creators = item
                .get("creators")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .take(5)
                        .map(|c| plain(c.get("description"), 300))
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(", ")
                })
                .unwrap_or_default();
            let cultures = item
                .get("culture")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .take(5)
                        .map(|c| plain(Some(c), 300))
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(", ")
                })
                .unwrap_or_default();
            build_resource(ResourceDraft {
                id: format!("cleveland:{id}"),
                provider: "cleveland",
                title: plain(item.get("title"), 300),
                source_url: text_of(item.get("url"), 2048),
                image_url: img,
                creator: creators,
                date_label: plain(item.get("creation_date"), 100),
                credit: plain(item.get("creditline"), 500),
                description: [
                    cultures,
                    plain(item.get("type"), 300),
                    plain(item.get("technique"), 300),
                ]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
                license: "CC0",
                fetched_at: fetched_at.clone(),
                ..Default::default()
            })
        };
        if let Some(r) = res {
            mapped.push(r);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider, status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "공식 API에서 공개 이용 표시와 이미지 출처를 확인한 자료만 표시해요. 전체 건수는 권리 필터 적용 전 제공처 검색 건수이며, 초상·상표 등 기타 권리는 원문을 확인하세요.".into(),
    }))
}

pub(super) fn translate_kw(term: &str) -> &str {
    POLY_AMBIENT_KW
        .iter()
        .find(|(k, _)| *k == term)
        .map(|(_, v)| *v)
        .unwrap_or(term)
}

fn search_polyhaven(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let mut sources = Vec::new();
    for kind in ["hdris", "textures", "models"] {
        if let Ok((UpstreamVal::Json(root), at)) = client.fetch(
            &format!("https://api.polyhaven.com/assets?type={kind}"),
            &[],
            UpstreamBody::Json,
        ) {
            sources.push((root, at));
        }
    }
    if sources.is_empty() {
        return Err(UpstreamErr::Other("upstream_response"));
    }
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|t| translate_kw(t).to_ascii_lowercase())
        .collect();
    let mut matched: Vec<(String, Value, String, u64)> = Vec::new();
    for (root, at) in &sources {
        let Some(map) = root.as_object() else {
            continue;
        };
        for (id, item) in map {
            let ty = item.get("type").and_then(|v| v.as_u64());
            let ty_label = match ty {
                Some(0) => "HDRI",
                Some(1) => "텍스처",
                Some(2) => "3D 모델",
                _ => "소재",
            };
            let mut parts = vec![
                id.clone(),
                plain(item.get("name"), 1200),
                plain(item.get("description"), 1200),
                plain(item.get("category"), 1200),
                ty_label.to_string(),
            ];
            if let Some(tags) = item.get("tags").and_then(|v| v.as_array()) {
                parts.extend(tags.iter().map(|t| plain(Some(t), 1200)));
            }
            if let Some(auths) = item.get("authors").and_then(|v| v.as_object()) {
                parts.extend(auths.keys().cloned());
            }
            let hay = parts.join(" ").to_ascii_lowercase();
            if terms.iter().all(|t| hay.contains(t)) {
                matched.push((
                    id.clone(),
                    item.clone(),
                    at.clone(),
                    json_u64(item.get("download_count")).unwrap_or(0),
                ));
            }
        }
    }
    matched.sort_by(|a, b| b.3.cmp(&a.3).then_with(|| a.0.cmp(&b.0)));
    let total = matched.len();
    let offset = (page - 1) * PAGE_SIZE;
    let slice_len = total.saturating_sub(offset).min(PAGE_SIZE);
    let mut items = Vec::new();
    for (id, item, at, _) in matched.into_iter().skip(offset).take(PAGE_SIZE) {
        let Some(img) = valid_https_url(
            &text_of(item.get("thumbnail_url"), 2048),
            &["cdn.polyhaven.com"],
        ) else {
            continue;
        };
        let ty = match item.get("type").and_then(|v| v.as_u64()) {
            Some(0) => "HDRI",
            Some(1) => "텍스처",
            Some(2) => "3D 모델",
            _ => continue,
        };
        let authors: Vec<String> = item
            .get("authors")
            .and_then(|v| v.as_object())
            .map(|m| {
                m.keys()
                    .filter(|k| !k.is_empty())
                    .take(8)
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        let tags: Vec<String> = item
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| {
                        let s = plain(Some(t), 80);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(12)
                    .collect()
            })
            .unwrap_or_default();
        let max_res = item
            .get("max_resolution")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|n| n.as_u64()).max().unwrap_or(0))
            .unwrap_or(0);
        let polys = json_u64(item.get("polycount")).unwrap_or(0);
        let meta = [
            ty.to_string(),
            plain(item.get("category"), 240),
            if max_res >= 1024 {
                format!("최대 {}K", max_res / 1024)
            } else if max_res > 0 {
                format!("최대 {max_res}")
            } else {
                String::new()
            },
            if polys > 0 {
                format!("폴리곤 {polys}")
            } else {
                String::new()
            },
            if !tags.is_empty() {
                format!("태그 {}", tags.join(", "))
            } else {
                String::new()
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let date_label = item
            .get("date_published")
            .and_then(|v| v.as_u64())
            .filter(|&n| n > 0)
            .map(|s| format_iso8601_utc(s * 1000)[..10].to_string())
            .unwrap_or_default();
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("polyhaven:{id}"),
            provider: "polyhaven",
            title: plain(item.get("name"), 300),
            creator: authors.join(", "),
            description: [plain(item.get("description"), 750), meta]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
            source_url: format!("https://polyhaven.com/a/{id}"),
            image_url: img,
            credit: if authors.is_empty() {
                "Poly Haven".into()
            } else {
                format!("Poly Haven · {}", authors.join(", "))
            },
            date_label,
            license: "CC0",
            fetched_at: at,
            ..Default::default()
        }) {
            items.push(res);
        }
    }
    let fetched_at = sources.first().map(|s| s.1.clone());
    let partial = sources.len() < 3 || items.len() < slice_len;
    let suffix = if sources.len() < 3 {
        " 일부 소재 유형은 현재 응답하지 않았어요."
    } else {
        ""
    };
    Ok(search_result_json(SearchOutcome {
        provider: "polyhaven", status: if partial { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > page * PAGE_SIZE, fetched_at, total: Some(total as u64),
        message: format!("Poly Haven의 CC0 HDRI·텍스처·3D 모델을 메타데이터로 검색해요. 라이브 API 출처를 표시하며 실제 파일 크기·포맷·의존성은 원문에서 확인하세요.{suffix}"),
    }))
}
