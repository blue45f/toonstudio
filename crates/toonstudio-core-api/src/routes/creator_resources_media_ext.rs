//! `creator-resources` 확장 미디어 제공처 (`googlefonts`, `gbif`, `musicbrainz`, `internetarchive`, `metweather`).

use serde_json::Value;

use super::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use super::creator_resources_books_ref::join_arr;
use super::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json, text_of,
    ResourceDraft, SearchOutcome,
};
use super::creator_resources_locale::resolve_gbif_species_alias;
use crate::http_types::percent_encode_component;

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match (host, path) {
        ("www.googleapis.com", "/webfonts/v1/webfonts") => {
            obj.get("kind").and_then(|v| v.as_str()) == Some("webfonts#webfontList")
                && obj
                    .get("items")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| {
                        a.len() <= 2500
                            && a.iter().all(|it| {
                                !text_of(it.get("family"), 200).is_empty()
                                    && it.get("variants").is_some_and(|v| v.is_array())
                                    && it.get("subsets").is_some_and(|v| v.is_array())
                                    && !text_of(it.get("category"), 40).is_empty()
                            })
                    })
        }
        ("api.gbif.org", "/v1/species/match") => {
            obj.get("matchType").and_then(|v| v.as_str()) == Some("NONE")
                || (json_u64(obj.get("usageKey")).is_some()
                    && !plain(obj.get("scientificName"), 300).is_empty()
                    && obj.get("confidence").and_then(|v| v.as_f64()).is_some())
        }
        ("api.gbif.org", "/v1/occurrence/search") => {
            json_u64(obj.get("count")).is_some()
                && json_u64(obj.get("offset")).is_some()
                && json_u64(obj.get("limit")).is_some_and(|n| n <= PAGE_SIZE as u64)
                && obj
                    .get("results")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        ("musicbrainz.org", "/ws/2/artist/") => {
            json_u64(obj.get("count")).is_some()
                && json_u64(obj.get("offset")).is_some()
                && obj
                    .get("artists")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        ("archive.org", "/advancedsearch.php") => {
            obj.get("responseHeader")
                .and_then(|h| h.get("status"))
                .and_then(|v| v.as_u64())
                == Some(0)
                && json_u64(obj.get("response").and_then(|r| r.get("numFound"))).is_some()
                && json_u64(obj.get("response").and_then(|r| r.get("start"))).is_some()
                && obj
                    .get("response")
                    .and_then(|r| r.get("docs"))
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        ("api.met.no", "/weatherapi/locationforecast/2.0/compact") => {
            let geom = obj.get("geometry");
            let props = obj.get("properties");
            obj.get("type").and_then(|v| v.as_str()) == Some("Feature")
                && geom.and_then(|g| g.get("type")).and_then(|v| v.as_str()) == Some("Point")
                && geom
                    .and_then(|g| g.get("coordinates"))
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() >= 2)
                && !plain(
                    props
                        .and_then(|p| p.get("meta"))
                        .and_then(|m| m.get("updated_at")),
                    40,
                )
                .is_empty()
                && props
                    .and_then(|p| p.get("timeseries"))
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= 300)
        }
        _ => false,
    }
}

pub(super) fn search(
    provider: &'static str,
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    match provider {
        "googlefonts" => search_google_fonts(query, page, key, client),
        "gbif" => search_gbif(query, page, client),
        "musicbrainz" => search_musicbrainz(query, page, client),
        "internetarchive" => search_internetarchive(query, page, client),
        "metweather" => search_metweather(query, page, client),
        _ => Err(UpstreamErr::Other("unsupported")),
    }
}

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

fn search_google_fonts(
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

fn search_gbif(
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

fn search_musicbrainz(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let cleaned: String = query
        .replace(['"', '\\'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect();
    let qs = encode_params(&[
        ("query", &format!("artist:{cleaned}")),
        ("fmt", "json"),
        ("limit", "12"),
        ("offset", &((page - 1) * PAGE_SIZE).to_string()),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://musicbrainz.org/ws/2/artist/?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("count")).unwrap_or(0);
    let rows = root
        .get("artists")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 80);
        let name = plain(item.get("name"), 300);
        if id.len() != 36 || name.is_empty() {
            continue;
        }
        let life = item.get("life-span");
        let begin = plain(life.and_then(|l| l.get("begin")), 20);
        let span = [begin.clone(), plain(life.and_then(|l| l.get("end")), 20)]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("–");
        let desc = [
            plain(item.get("type"), 80),
            {
                let c = plain(item.get("country"), 20);
                if c.is_empty() {
                    String::new()
                } else {
                    format!("국가 {c}")
                }
            },
            if span.is_empty() {
                String::new()
            } else {
                format!("활동 기간 {span}")
            },
            plain(item.get("disambiguation"), 300),
            item.get("score")
                .and_then(|v| v.as_u64())
                .map(|n| format!("검색 일치도 {n}"))
                .unwrap_or_default(),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("musicbrainz:{id}"),
            provider: "musicbrainz",
            title: name,
            description: desc,
            source_url: format!("https://musicbrainz.org/artist/{id}"),
            credit: "MusicBrainz artist metadata".into(),
            date_label: begin,
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "musicbrainz", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "MusicBrainz의 음악가 메타데이터예요. 음원 파일이나 음악 사용 허가를 제공하지 않으며 작품 BGM 사용 권리는 별도로 확인해야 해요.".into(),
    }))
}

fn search_internetarchive(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let cleaned: String = query
        .replace(['"', '\\'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect();
    let qs = encode_params(&[
        ("q", &cleaned),
        ("rows", "12"),
        ("page", &page.to_string()),
        ("output", "json"),
        ("fl[]", "identifier"),
        ("fl[]", "title"),
        ("fl[]", "creator"),
        ("fl[]", "date"),
        ("fl[]", "description"),
        ("fl[]", "mediatype"),
        ("fl[]", "language"),
        ("fl[]", "subject"),
        ("sort[]", "downloads desc"),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://archive.org/advancedsearch.php?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let resp = root.get("response");
    let total = json_u64(resp.and_then(|r| r.get("numFound"))).unwrap_or(0);
    let rows = resp
        .and_then(|r| r.get("docs"))
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("identifier"), 200);
        let title = join_arr(item.get("title"), 300);
        if id.is_empty()
            || title.is_empty()
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            continue;
        }
        let desc = [
            {
                let m = join_arr(item.get("mediatype"), 80);
                if m.is_empty() {
                    String::new()
                } else {
                    format!("유형 {m}")
                }
            },
            {
                let l = join_arr(item.get("language"), 120);
                if l.is_empty() {
                    String::new()
                } else {
                    format!("언어 {l}")
                }
            },
            {
                let s = join_arr(item.get("subject"), 300);
                if s.is_empty() {
                    String::new()
                } else {
                    format!("주제 {s}")
                }
            },
            join_arr(item.get("description"), 700),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("internetarchive:{id}"),
            provider: "internetarchive",
            title,
            creator: join_arr(item.get("creator"), 300),
            description: desc,
            source_url: format!("https://archive.org/details/{id}"),
            credit: "Internet Archive item metadata · 항목별 권리 확인".into(),
            date_label: join_arr(item.get("date"), 40),
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "internetarchive", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Internet Archive의 항목 메타데이터와 원문 링크예요. 컬렉션·파일마다 권리가 다르므로 이 화면에서는 파일을 직접 가져오지 않아요.".into(),
    }))
}

fn search_metweather(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let coords = match query.trim() {
        "서울" => Some((37.5665_f64, 126.9780)),
        "부산" => Some((35.1796, 129.0756)),
        "제주" => Some((33.4996, 126.5312)),
        "도쿄" => Some((35.6762, 139.6503)),
        "오키나와" => Some((26.2124, 127.6809)),
        "런던" => Some((51.5072, -0.1276)),
        "파리" => Some((48.8566, 2.3522)),
        "뉴욕" => Some((40.7128, -74.0060)),
        raw => {
            let parts: Vec<&str> = raw
                .split(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | '/'))
                .filter(|s| !s.is_empty())
                .collect();
            if parts.len() == 2 {
                match (parts[0].parse::<f64>(), parts[1].parse::<f64>()) {
                    (Ok(lat), Ok(lon))
                        if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon) =>
                    {
                        Some((
                            (lat * 10000.0).round() / 10000.0,
                            (lon * 10000.0).round() / 10000.0,
                        ))
                    }
                    _ => None,
                }
            } else {
                None
            }
        }
    };
    let Some((lat, lon)) = coords else {
        return Ok(search_result_json(SearchOutcome {
            provider: "metweather",
            status: "ready",
            items: Vec::new(),
            page,
            has_more: false,
            fetched_at: None,
            total: Some(0),
            message: "서울·제주 같은 주요 도시나 '37.57, 126.98' 형식의 위도·경도를 입력하세요."
                .into(),
        }));
    };
    let qs = encode_params(&[("lat", &lat.to_string()), ("lon", &lon.to_string())]);
    let (val, fetched_at) = client.fetch(
        &format!("https://api.met.no/weatherapi/locationforecast/2.0/compact?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let rows = root
        .get("properties")
        .and_then(|p| p.get("timeseries"))
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let total = rows.len() as u64;
    let off = (page - 1) * PAGE_SIZE;
    let slice_len = rows.len().saturating_sub(off).min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().skip(off).take(PAGE_SIZE) {
        let time = text_of(item.get("time"), 40);
        if time.len() < 10 {
            continue;
        }
        let data = item.get("data");
        let inst = data
            .and_then(|d| d.get("instant"))
            .and_then(|i| i.get("details"));
        let next = data.and_then(|d| {
            d.get("next_1_hours")
                .or_else(|| d.get("next_6_hours"))
                .or_else(|| d.get("next_12_hours"))
        });
        let code = plain(
            next.and_then(|n| n.get("summary"))
                .and_then(|s| s.get("symbol_code")),
            80,
        );
        let sym = match code
            .trim_end_matches("_day")
            .trim_end_matches("_night")
            .trim_end_matches("_polartwilight")
        {
            "clearsky" => "맑음",
            "fair" => "대체로 맑음",
            "partlycloudy" => "구름 조금",
            "cloudy" => "흐림",
            "fog" => "안개",
            "lightrain" => "약한 비",
            "rain" => "비",
            "heavyrain" => "강한 비",
            "lightsnow" => "약한 눈",
            "snow" => "눈",
            "heavysnow" => "강한 눈",
            "sleet" => "진눈깨비",
            "" => "예보",
            other => other,
        };
        let f = |v: Option<&Value>, unit: &str, label: &str| {
            v.and_then(|x| x.as_f64())
                .filter(|n| n.is_finite())
                .map(|n| format!("{label} {n}{unit}"))
                .unwrap_or_default()
        };
        let desc = [
            f(inst.and_then(|d| d.get("air_temperature")), "°C", "기온"),
            f(inst.and_then(|d| d.get("cloud_area_fraction")), "%", "구름"),
            f(inst.and_then(|d| d.get("relative_humidity")), "%", "습도"),
            f(inst.and_then(|d| d.get("wind_speed")), "m/s", "바람"),
            f(
                next.and_then(|n| n.get("details"))
                    .and_then(|d| d.get("precipitation_amount")),
                "mm",
                "강수",
            ),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("metweather:{lat}:{lon}:{time}"),
            provider: "metweather",
            title: format!("{} · {sym}", time.replace('T', " ").replace('Z', " UTC")),
            creator: "MET Norway · CC BY 4.0".into(),
            description: desc,
            source_url: format!("https://api.met.no/weatherapi/locationforecast/2.0/compact?{qs}"),
            credit: "Weather forecast from Meteorologisk institutt (MET Norway)".into(),
            date_label: time.chars().take(10).collect(),
            license: "CC-BY-4.0",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "metweather", status: if items.len() < slice_len { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "MET Norway Locationforecast 2.0의 시간대별 하늘·날씨 예보예요. CC BY 4.0 조건에 따라 작품 참고 크레딧에 Meteorologisk institutt 출처를 표기하세요.".into(),
    }))
}
