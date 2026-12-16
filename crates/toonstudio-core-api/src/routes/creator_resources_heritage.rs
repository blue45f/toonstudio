//! `creator-resources` 국제 문화유산·백과 제공처 (`smithsonian`, `europeana`, `dpla`, `wikimedia`).

use serde_json::Value;

use super::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use super::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json, text_of,
    valid_https_url, ResourceDraft, SearchOutcome,
};
use super::creator_resources_intl_kr::clean_query_intl;
use crate::crypto::format_iso8601_utc;
use crate::http_types::percent_encode_component;

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match host {
        "api.si.edu" if path == "/openaccess/api/v1.0/search" => {
            obj.get("status").and_then(|v| v.as_u64()) == Some(200)
                && obj.get("responseCode").and_then(|v| v.as_u64()) == Some(1)
                && obj
                    .get("response")
                    .and_then(|r| r.get("rowCount"))
                    .and_then(|v| v.as_u64())
                    .is_some()
                && obj
                    .get("response")
                    .and_then(|r| r.get("rows"))
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        "api.europeana.eu" if path == "/record/v2/search.json" => {
            obj.get("success").and_then(|v| v.as_bool()) == Some(true)
                && json_u64(obj.get("itemsCount")).is_some()
                && json_u64(obj.get("totalResults")).is_some()
                && obj
                    .get("items")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        "api.dp.la" if path == "/v2/items" => {
            json_u64(obj.get("count")).is_some()
                && json_u64(obj.get("start")).is_some()
                && json_u64(obj.get("limit")).is_some()
                && obj
                    .get("docs")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        "wikimedia.org" if path.starts_with("/api/rest_v1/metrics/pageviews/per-article/") => obj
            .get("items")
            .and_then(|v| v.as_array())
            .is_some_and(|arr| {
                arr.len() <= 31
                    && arr.iter().all(|it| {
                        it.get("project").and_then(|v| v.as_str()) == Some("ko.wikipedia")
                            && it.get("granularity").and_then(|v| v.as_str()) == Some("daily")
                            && it
                                .get("timestamp")
                                .and_then(|v| v.as_str())
                                .is_some_and(|t| {
                                    t.len() == 10 && t.bytes().all(|b| b.is_ascii_digit())
                                })
                            && json_u64(it.get("views")).is_some()
                    })
            }),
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
        "smithsonian" => search_smithsonian(query, page, key, client),
        "europeana" => search_europeana(query, page, key, client),
        "dpla" => search_dpla(query, page, key, client),
        "wikimedia" => search_wikimedia(query, page, client),
        _ => Err(UpstreamErr::Other("unsupported")),
    }
}

fn joined_strings(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|e| {
                let s = if e.is_string() {
                    plain(Some(e), max)
                } else {
                    plain(e.get("content"), max)
                };
                (!s.is_empty()).then_some(s)
            })
            .collect::<Vec<_>>()
            .join(", ")
            .chars()
            .take(max)
            .collect(),
        _ => plain(v, max),
    }
}

fn search_smithsonian(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let cleaned = clean_query_intl(query);
    let lower = cleaned.to_ascii_lowercase();
    let cc0_q = if lower.contains("usage:") && lower.contains("cc0") {
        cleaned
    } else {
        format!("({cleaned}) AND usage:CC0")
    };
    let start = ((page - 1) * PAGE_SIZE).to_string();
    let url = format!(
        "https://api.si.edu/openaccess/api/v1.0/search?{}",
        encode_params(&[
            ("q", &cc0_q),
            ("rows", "12"),
            ("start", &start),
            ("api_key", key)
        ])
    );
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let resp = root.get("response");
    let total = json_u64(resp.and_then(|r| r.get("rowCount"))).unwrap_or(0);
    let rows = resp
        .and_then(|r| r.get("rows"))
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 180);
        let obj_id = text_of(item.get("url"), 180);
        let desc_node = item
            .get("content")
            .and_then(|c| c.get("descriptiveNonRepeating"));
        let idx_node = item.get("content").and_then(|c| c.get("indexedStructured"));
        let mut title = plain(item.get("title"), 300);
        if title.is_empty() {
            title = plain(
                desc_node
                    .and_then(|d| d.get("title"))
                    .and_then(|t| t.get("content")),
                300,
            );
        }
        if id.is_empty()
            || obj_id.is_empty()
            || title.is_empty()
            || !obj_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'.' | b'_' | b'-'))
        {
            continue;
        }
        let creator_ft = item
            .get("content")
            .and_then(|c| c.get("freetext"))
            .and_then(|f| f.get("name"))
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|e| {
                        let s = plain(e.get("content"), 160);
                        (!s.is_empty()).then_some(s)
                    })
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        let creator = if creator_ft.is_empty() {
            joined_strings(idx_node.and_then(|i| i.get("name")), 300)
        } else {
            creator_ft
        };
        let ds = plain(desc_node.and_then(|d| d.get("data_source")), 180);
        let desc = [
            ds.clone(),
            joined_strings(idx_node.and_then(|i| i.get("object_type")), 180),
            joined_strings(idx_node.and_then(|i| i.get("place")), 180),
            joined_strings(idx_node.and_then(|i| i.get("topic")), 300),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let cc0_meta = plain(
            desc_node
                .and_then(|d| d.get("metadata_usage"))
                .and_then(|m| m.get("access")),
            40,
        ) == "CC0";
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("smithsonian:{id}"),
            provider: "smithsonian",
            title,
            creator,
            description: desc,
            source_url: format!(
                "https://www.si.edu/object/{}",
                percent_encode_component(&obj_id)
            ),
            credit: if ds.is_empty() {
                "Smithsonian Open Access".into()
            } else {
                format!("Smithsonian Open Access · {ds}")
            },
            date_label: joined_strings(idx_node.and_then(|i| i.get("date")), 80),
            license: "metadata-only",
            rights_statement: if cc0_meta {
                "Smithsonian 레코드 메타데이터 CC0 표시 · 미디어와 제3자 권리는 원문에서 별도 확인"
            } else {
                "Smithsonian 검색 메타데이터 · 미디어와 제3자 권리는 원문에서 별도 확인"
            }
            .into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "smithsonian",
        status: if items.len() < cap { "partial" } else { "ready" },
        items, page, has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Smithsonian Open Access 검색 메타데이터예요. 레코드의 CC0 메타데이터 표시와 별개로 이미지·3D·인물·상표 등 미디어 권리는 원문에서 다시 확인해요.".into(),
    }))
}

fn first_text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|e| {
                let s = plain(Some(e), max);
                (!s.is_empty()).then_some(s)
            })
            .next()
            .unwrap_or_default(),
        _ => plain(v, max),
    }
}

fn search_europeana(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let start = ((page - 1) * PAGE_SIZE + 1).to_string();
    let qs = encode_params(&[
        ("wskey", key),
        ("query", &clean_query_intl(query)),
        ("reusability", "open"),
        ("rows", "12"),
        ("start", &start),
        ("profile", "minimal"),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://api.europeana.eu/record/v2/search.json?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("totalResults")).unwrap_or(0);
    let rows = root
        .get("items")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 240);
        let guid = text_of(item.get("guid"), 2048);
        let title = first_text(item.get("title"), 300);
        if id.is_empty()
            || title.is_empty()
            || valid_https_url(&guid, &["www.europeana.eu"]).is_none()
            || !guid.starts_with("https://www.europeana.eu/item/")
        {
            continue;
        }
        let mut prov = first_text(item.get("dataProvider"), 180);
        if prov.is_empty() {
            prov = first_text(item.get("provider"), 180);
        }
        let rights = first_text(item.get("rights"), 500);
        let ty = joined_strings(item.get("type"), 100);
        let country = joined_strings(item.get("country"), 140);
        let desc = [
            prov.clone(),
            if ty.is_empty() {
                String::new()
            } else {
                format!("유형 {ty}")
            },
            if country.is_empty() {
                String::new()
            } else {
                format!("국가 {country}")
            },
            joined_strings(item.get("dcDescription"), 700),
            if rights.is_empty() {
                "권리 원문 확인".into()
            } else {
                format!("권리 {rights}")
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!(
                "europeana:{}",
                percent_encode_component(&id)
                    .chars()
                    .take(150)
                    .collect::<String>()
            ),
            provider: "europeana",
            title,
            creator: joined_strings(item.get("dcCreator"), 300),
            description: desc,
            source_url: guid,
            credit: if prov.is_empty() {
                "Europeana".into()
            } else {
                format!("Europeana · {prov}")
            },
            date_label: first_text(item.get("year"), 40),
            license: "metadata-only",
            rights_statement: if rights.is_empty() {
                "Europeana 메타데이터 검색 · 원 제공기관의 현재 권리 문구 확인".into()
            } else {
                rights
            },
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "europeana", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Europeana 통합검색 메타데이터예요. 소재 이용 범위는 각 원 제공기관의 현재 rights statement를 최종 기준으로 해요.".into(),
    }))
}

fn search_dpla(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("q", &clean_query_intl(query)),
        ("page_size", "12"),
        ("page", &page.to_string()),
        ("api_key", key),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://api.dp.la/v2/items?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("count")).unwrap_or(0);
    let rows = root
        .get("docs")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 80);
        let sr = item.get("sourceResource");
        let title = first_text(sr.and_then(|s| s.get("title")), 300);
        if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) || title.is_empty() {
            continue;
        }
        let lid = id.to_ascii_lowercase();
        let prov = first_text(item.get("provider").and_then(|p| p.get("name")), 200);
        let ty = joined_strings(sr.and_then(|s| s.get("type")), 100);
        let sp = joined_strings(sr.and_then(|s| s.get("spatial")), 200);
        let sj = joined_strings(sr.and_then(|s| s.get("subject")), 300);
        let desc = [
            prov.clone(),
            if ty.is_empty() {
                String::new()
            } else {
                format!("유형 {ty}")
            },
            if sp.is_empty() {
                String::new()
            } else {
                format!("장소 {sp}")
            },
            if sj.is_empty() {
                String::new()
            } else {
                format!("주제 {sj}")
            },
            joined_strings(sr.and_then(|s| s.get("description")), 700),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("dpla:{lid}"),
            provider: "dpla",
            title,
            creator: joined_strings(sr.and_then(|s| s.get("creator")), 300),
            description: desc,
            source_url: format!("https://dp.la/item/{lid}"),
            credit: if prov.is_empty() {
                "DPLA".into()
            } else {
                format!("DPLA · {prov}")
            },
            date_label: joined_strings(sr.and_then(|s| s.get("date")), 80),
            license: "metadata-only",
            rights_statement:
                "DPLA 통합 메타데이터 · 원 제공기관의 현재 권리 문구와 에셋 조건 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "dpla", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "DPLA 통합검색 메타데이터예요. 이미지·원문은 직접 가져오지 않으며 원 제공기관의 현재 권리와 이용조건을 확인해요.".into(),
    }))
}

fn search_wikimedia(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    if page > 1 {
        return Ok(search_result_json(SearchOutcome {
            provider: "wikimedia",
            status: "ready",
            items: Vec::new(),
            page,
            has_more: false,
            fetched_at: None,
            total: Some(0),
            message: "Wikimedia 관심 신호는 검색어별 최근 30일 집계 1건만 제공해요.".into(),
        }));
    }
    let article = clean_query_intl(query).replace(' ', "_");
    let day_ms = 86_400_000_u64;
    let midnight = (client.now_ms / day_ms) * day_ms;
    let fmt_day = |ms: u64| format_iso8601_utc(ms)[..10].replace('-', "");
    let url = format!(
        "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/ko.wikipedia/all-access/user/{}/daily/{}/{}",
        percent_encode_component(&article), fmt_day(midnight.saturating_sub(30 * day_ms)), fmt_day(midnight.saturating_sub(day_ms))
    );
    let (val, fetched_at) = match client.fetch(&url, &[], UpstreamBody::Json) {
        Ok(ok) => ok,
        Err(UpstreamErr::HttpStatus(404)) => {
            return Ok(search_result_json(SearchOutcome {
                provider: "wikimedia", status: "ready", items: Vec::new(), page, has_more: false, fetched_at: None, total: Some(0),
                message: "한국어 위키백과에서 해당 문서를 찾지 못했어요. 문서 제목이 정확한지 확인해 보세요.".into(),
            }));
        }
        Err(e) => return Err(e),
    };
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let rows = root
        .get("items")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let item = if rows.is_empty() {
        None
    } else {
        let mut total = 0_u64;
        let mut peak = (0_u64, String::new());
        let mut daily = Vec::with_capacity(rows.len());
        let mut name = plain(rows[0].get("article"), 160);
        if name.is_empty() {
            name = article;
        }
        for r in rows {
            let v = json_u64(r.get("views")).unwrap_or(0);
            let ts = text_of(r.get("timestamp"), 10);
            let d = format!("{}-{}-{}", &ts[0..4], &ts[4..6], &ts[6..8]);
            total += v;
            if v >= peak.0 && peak.1.is_empty() || v > peak.0 {
                peak = (v, d.clone());
            }
            daily.push((d, v));
        }
        let slug = percent_encode_component(&name);
        let avg = total / rows.len() as u64;
        build_resource(ResourceDraft {
            id: format!("wikimedia:{}", slug.chars().take(150).collect::<String>()),
            provider: "wikimedia",
            title: format!("{} · 최근 30일 백과 조회", name.replace('_', " ")),
            description: format!("총 {total}회 · 일평균 {avg}회 · 최고 {} {}회. 백과 문서 조회 신호이며 독자 수·매출·작품 성공 가능성을 뜻하지 않아요.", peak.1, peak.0),
            source_url: format!("https://ko.wikipedia.org/wiki/{slug}"),
            credit: "Wikimedia Pageviews API · ko.wikipedia".into(),
            date_label: format!("{}–{}", daily.first().map(|x| x.0.as_str()).unwrap_or(""), daily.last().map(|x| x.0.as_str()).unwrap_or("")),
            license: "metadata-only",
            rights_statement: "집계 조회 통계 메타데이터 · 원문 내용과 미디어의 권리는 별도 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            daily_views: Some(daily),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        })
    };
    let count = usize::from(item.is_some()) as u64;
    Ok(search_result_json(SearchOutcome {
        provider: "wikimedia", status: if count == 1 { "ready" } else { "partial" },
        items: item.into_iter().collect(), page, has_more: false, fetched_at: Some(fetched_at), total: Some(count),
        message: "한국어 위키백과 문서의 최근 30일 조회 추이예요. 검색 관심 참고 신호로만 사용하며 사실 검증·독자 수·매출과 합산하지 않아요.".into(),
    }))
}
