#![forbid(unsafe_code)]
//! `creator-resources` 확장 미디어 제공처: MusicBrainz, Internet Archive, MET Norway 검색 어댑터.

use serde_json::Value;

use crate::routes::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use crate::routes::creator_resources_books_ref::join_arr;
use crate::routes::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json, text_of,
    ResourceDraft, SearchOutcome,
};

pub(super) fn search_musicbrainz(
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

pub(super) fn search_internetarchive(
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

pub(super) fn search_metweather(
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
