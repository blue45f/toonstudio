//! `creator-resources` 3D 소재·사진 참고 제공처 (`ambientcg`, `nasa`, `vam`, `rijksmuseum`).

use serde_json::Value;

use super::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use super::creator_resources_contract::{
    build_resource, dedup_items, encode_params, json_u64, plain, search_result_json, text_of,
    valid_https_url, ResourceDraft, SearchOutcome,
};
use super::creator_resources_locale::strip_html_plain;
use super::creator_resources_providers::translate_kw;
use crate::http_types::percent_encode_component;

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match (host, path) {
        ("ambientcg.com", "/api/v3/assets") => {
            json_u64(obj.get("totalResults")).is_some()
                && obj
                    .get("assets")
                    .and_then(|v| v.as_array())
                    .is_some_and(|a| a.len() <= PAGE_SIZE)
        }
        ("images-api.nasa.gov", "/search") => {
            let col = obj.get("collection");
            col.and_then(|c| c.get("items"))
                .is_some_and(|v| v.is_array())
                && json_u64(
                    col.and_then(|c| c.get("metadata"))
                        .and_then(|m| m.get("total_hits")),
                )
                .is_some()
        }
        ("api.vam.ac.uk", "/v2/objects/search") => {
            obj.get("records").is_some_and(|v| v.is_array())
                && json_u64(obj.get("info").and_then(|i| i.get("record_count"))).is_some()
        }
        ("data.rijksmuseum.nl", "/search/collection") => {
            obj.get("orderedItems").is_some_and(|v| v.is_array())
                && json_u64(obj.get("partOf").and_then(|p| p.get("totalItems"))).is_some()
        }
        ("data.rijksmuseum.nl", p)
            if p.starts_with('/')
                && p[1..].bytes().all(|b| b.is_ascii_digit())
                && !p[1..].is_empty() =>
        {
            obj.get("id").and_then(|v| v.as_str()) == Some(&format!("https://id.rijksmuseum.nl{p}"))
        }
        _ => false,
    }
}

pub(super) fn search(
    provider: &'static str,
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    match provider {
        "ambientcg" => search_ambientcg(query, page, client),
        "nasa" | "vam" => search_reference_media(provider, query, page, client),
        "rijksmuseum" => search_rijksmuseum(query, page, client),
        _ => Err(UpstreamErr::Other("unsupported")),
    }
}

fn search_ambientcg(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let localized = query
        .split_whitespace()
        .map(translate_kw)
        .collect::<Vec<_>>()
        .join(" ");
    let qs = encode_params(&[
        ("q", &localized), ("type", "material,hdri,decal,atlas,3d-model,terrain"),
        ("sort", "popular"), ("limit", "12"), ("offset", &((page - 1) * PAGE_SIZE).to_string()),
        ("include", "type,releaseDate,shortDescription,title,url,tags,dimensions,downloadStatistics,technique,thumbnails"),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://ambientcg.com/api/v3/assets?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("totalResults")).unwrap_or(0);
    let rows = root
        .get("assets")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    if total > ((page - 1) * PAGE_SIZE) as u64 && cap == 0 {
        return Err(UpstreamErr::Other("upstream_schema"));
    }
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 160);
        let ty = text_of(item.get("type"), 40);
        let ty_label = match ty.as_str() {
            "material" => "PBR 재질",
            "hdri" => "HDRI",
            "decal" => "데칼",
            "atlas" => "아틀라스",
            "3d-model" => "3D 모델",
            "terrain" => "지형",
            _ => continue,
        };
        if id.is_empty()
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            continue;
        }
        let thumbs = item.get("thumbnails");
        let raw_thumb = ["512-WEBP", "512-PNG", "256-WEBP"]
            .iter()
            .find_map(|k| thumbs.and_then(|t| t.get(*k)).and_then(|v| v.as_str()))
            .unwrap_or("");
        let Some(img) = valid_https_url(raw_thumb, &["acg-media.struffelproductions.com"]) else {
            continue;
        };
        let src = valid_https_url(
            &text_of(item.get("url"), 2048),
            &["ambientcg.com", "www.ambientcg.com"],
        )
        .unwrap_or_else(|| format!("https://ambientcg.com/a/{id}"));
        let tags: Vec<String> = item
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| {
                        let s = plain(Some(t), 60);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(12)
                    .collect()
            })
            .unwrap_or_default();
        let meta = [
            ty_label.into(),
            plain(item.get("technique"), 100),
            if tags.is_empty() {
                String::new()
            } else {
                format!("태그 {}", tags.join(", "))
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("ambientcg:{id}"),
            provider: "ambientcg",
            title: plain(item.get("title"), 300),
            creator: "ambientCG contributors".into(),
            description: [plain(item.get("shortDescription"), 1200), meta]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
            source_url: src,
            image_url: img,
            credit: "ambientCG · CC0".into(),
            date_label: text_of(item.get("releaseDate"), 30),
            license: "CC0",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "ambientcg", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "ambientCG API v3의 CC0 재질·HDRI·데칼·3D 모델·지형을 검색해요. 미리보기와 메타데이터를 저장하고 실제 파일 포맷·해상도·의존성은 원문에서 확인하세요.".into(),
    }))
}

fn search_reference_media(
    provider: &'static str,
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let url = if provider == "nasa" {
        format!(
            "https://images-api.nasa.gov/search?{}",
            encode_params(&[
                ("q", query),
                ("media_type", "image"),
                ("page", &page.to_string()),
                ("page_size", "12")
            ])
        )
    } else {
        format!(
            "https://api.vam.ac.uk/v2/objects/search?{}",
            encode_params(&[
                ("q", query),
                ("page", &page.to_string()),
                ("page_size", "12"),
                ("images_exist", "1")
            ])
        )
    };
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(if provider == "nasa" {
        root.get("collection")
            .and_then(|c| c.get("metadata"))
            .and_then(|m| m.get("total_hits"))
    } else {
        root.get("info").and_then(|i| i.get("record_count"))
    })
    .unwrap_or(0);
    let rows = if provider == "nasa" {
        root.get("collection").and_then(|c| c.get("items"))
    } else {
        root.get("records")
    }
    .and_then(|v| v.as_array())
    .map(Vec::as_slice)
    .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    if total > ((page - 1) * PAGE_SIZE) as u64 && cap == 0 {
        return Err(UpstreamErr::Other("upstream_schema"));
    }
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let res = if provider == "nasa" {
            let d = item
                .get("data")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first());
            let nasa_id = text_of(d.and_then(|x| x.get("nasa_id")), 160);
            if nasa_id.is_empty()
                || !nasa_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
                || d.and_then(|x| x.get("media_type")).and_then(|v| v.as_str()) != Some("image")
            {
                continue;
            }
            let links = item
                .get("links")
                .and_then(|v| v.as_array())
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let href = links
                .iter()
                .find(|l| {
                    l.get("rel").and_then(|v| v.as_str()) == Some("preview")
                        && l.get("render").and_then(|v| v.as_str()) == Some("image")
                })
                .or_else(|| {
                    links
                        .iter()
                        .find(|l| l.get("render").and_then(|v| v.as_str()) == Some("image"))
                })
                .and_then(|l| l.get("href"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let Some(img) = valid_https_url(href, &["images-assets.nasa.gov"]) else {
                continue;
            };
            let center = plain(d.and_then(|x| x.get("center")), 100);
            let kws = d
                .and_then(|x| x.get("keywords"))
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|k| {
                            let s = plain(Some(k), 80);
                            (!s.is_empty()).then_some(s)
                        })
                        .take(10)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            build_resource(ResourceDraft {
                id: format!("nasa:{nasa_id}"),
                provider: "nasa",
                title: plain(d.and_then(|x| x.get("title")), 300),
                creator: {
                    let sc = plain(d.and_then(|x| x.get("secondary_creator")), 300);
                    if sc.is_empty() {
                        center.clone()
                    } else {
                        sc
                    }
                },
                description: [
                    plain(d.and_then(|x| x.get("description")), 1200),
                    if kws.is_empty() {
                        String::new()
                    } else {
                        format!("키워드 {}", kws.join(", "))
                    },
                ]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
                source_url: format!(
                    "https://images.nasa.gov/details/{}",
                    percent_encode_component(&nasa_id)
                ),
                image_url: img,
                credit: if center.is_empty() {
                    "NASA Images".into()
                } else {
                    format!("NASA Images · {center}")
                },
                date_label: text_of(d.and_then(|x| x.get("date_created")), 10),
                license: "reference-only",
                fetched_at: fetched_at.clone(),
                ..Default::default()
            })
        } else {
            let sys = text_of(item.get("systemNumber"), 120);
            let mut title = plain(item.get("_primaryTitle"), 300);
            if title.is_empty() {
                title = plain(item.get("objectType"), 300);
            }
            if sys.is_empty()
                || !sys
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            {
                continue;
            }
            let Some(img) = valid_https_url(
                &text_of(
                    item.get("_images")
                        .and_then(|i| i.get("_primary_thumbnail")),
                    2048,
                ),
                &["framemark.vam.ac.uk"],
            ) else {
                continue;
            };
            let maker = item.get("_primaryMaker");
            let acc = text_of(item.get("accessionNumber"), 100);
            let role = plain(maker.and_then(|m| m.get("association")), 100);
            let desc = [
                plain(item.get("objectType"), 160),
                plain(item.get("_primaryPlace"), 160),
                if role.is_empty() {
                    String::new()
                } else {
                    format!("역할 {role}")
                },
                if acc.is_empty() {
                    String::new()
                } else {
                    format!("소장번호 {acc}")
                },
            ]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
            build_resource(ResourceDraft {
                id: format!("vam:{sys}"),
                provider: "vam",
                title,
                creator: plain(maker.and_then(|m| m.get("name")), 200),
                description: desc,
                source_url: format!("https://collections.vam.ac.uk/item/{sys}/"),
                image_url: img,
                credit: "Victoria and Albert Museum, London".into(),
                date_label: plain(item.get("_primaryDate"), 100),
                license: "reference-only",
                fetched_at: fetched_at.clone(),
                ..Default::default()
            })
        };
        if let Some(r) = res {
            mapped.push(r);
        }
    }
    let items = dedup_items(mapped);
    let msg = if provider == "nasa" {
        "NASA Images의 공식 이미지 메타데이터와 안전한 미리보기를 제공해요. NASA 표장·인물·제3자 권리는 별도 정책을 확인하고 원본을 직접 재배포하지 않아요."
    } else {
        "V&A Collections API의 소장품 메타데이터와 미리보기예요. 이미지 이용 조건은 작품별 원문과 V&A 약관을 다시 확인하며 Studio 직접 가져오기는 차단해요."
    };
    Ok(search_result_json(SearchOutcome {
        provider,
        status: if items.len() < cap {
            "partial"
        } else {
            "ready"
        },
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: msg.into(),
    }))
}

fn collect_values<'a>(
    v: &'a Value,
    out: &mut Vec<&'a serde_json::Map<String, Value>>,
    depth: usize,
) {
    if depth > 24 || out.len() > 5000 {
        return;
    }
    match v {
        Value::Array(arr) => {
            for x in arr {
                collect_values(x, out, depth + 1);
            }
        }
        Value::Object(map) => {
            out.push(map);
            for x in map.values() {
                collect_values(x, out, depth + 1);
            }
        }
        _ => {}
    }
}

fn search_rijksmuseum(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let url = format!(
        "https://data.rijksmuseum.nl/search/collection?{}&imageAvailable=true",
        encode_params(&[("title", query)])
    );
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("partOf").and_then(|p| p.get("totalItems"))).unwrap_or(0);
    let ids: Vec<String> = root
        .get("orderedItems")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|x| {
                    let s = valid_https_url(
                        x.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                        &["id.rijksmuseum.nl"],
                    )?;
                    let id = s.rsplit('/').next()?;
                    (!id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
                        .then(|| id.to_string())
                })
                .take(100)
                .collect()
        })
        .unwrap_or_default();
    let offset = (page - 1) * PAGE_SIZE;
    let slice: Vec<String> = ids.into_iter().skip(offset).take(PAGE_SIZE).collect();
    if total > offset as u64 && page <= 9 && slice.is_empty() {
        return Err(UpstreamErr::Other("upstream_schema"));
    }
    let (mut mapped, mut failed) = (Vec::new(), 0usize);
    for id in slice {
        let Ok((UpstreamVal::Json(det), det_at)) = client.fetch(
            &format!("https://data.rijksmuseum.nl/{id}?_profile=la-framed"),
            &[],
            UpstreamBody::Json,
        ) else {
            failed += 1;
            continue;
        };
        let mut nodes = Vec::new();
        collect_values(&det, &mut nodes, 0);
        let en = "http://vocab.getty.edu/aat/300388277";
        let eng = |arr: Option<&Vec<Value>>, ty: Option<&str>| -> String {
            let cands: Vec<_> = arr
                .map(Vec::as_slice)
                .unwrap_or(&[])
                .iter()
                .filter(|n| ty.is_none() || n.get("type").and_then(|v| v.as_str()) == ty)
                .collect();
            let picked = cands
                .iter()
                .copied()
                .find(|n| {
                    n.get("language")
                        .and_then(|v| v.as_array())
                        .is_some_and(|l| {
                            l.iter()
                                .any(|x| x.get("id").and_then(|v| v.as_str()) == Some(en))
                        })
                })
                .or_else(|| cands.first().copied());
            plain(picked.and_then(|p| p.get("content")), 1200)
        };
        let title = eng(
            det.get("identified_by").and_then(|v| v.as_array()),
            Some("Name"),
        );
        if title.is_empty() {
            failed += 1;
            continue;
        }
        let website = nodes
            .iter()
            .find_map(|m| {
                valid_https_url(
                    m.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                    &["www.rijksmuseum.nl"],
                )
            })
            .unwrap_or_else(|| format!("https://id.rijksmuseum.nl/{id}"));
        let mut img_nodes = Vec::new();
        if let Some(r) = det.get("representation") {
            collect_values(r, &mut img_nodes, 0);
        }
        if let Some(arr) = det.get("shows").and_then(|v| v.as_array()) {
            for s in arr {
                if let Some(r) = s.get("representation") {
                    collect_values(r, &mut img_nodes, 0);
                }
                if let Some(d) = s.get("digitally_shown_by") {
                    collect_values(d, &mut img_nodes, 0);
                }
            }
        }
        let cc0 = img_nodes.iter().any(|n| {
            let nid = n.get("id").and_then(|v| v.as_str()).unwrap_or("");
            if nid.starts_with("https://data.rijksmuseum.nl/") {
                return false;
            }
            let mut rights = Vec::new();
            if let Some(st) = n.get("subject_to") {
                collect_values(st, &mut rights, 0);
            }
            if let Some(rg) = n.get("rights") {
                collect_values(rg, &mut rights, 0);
            }
            rights.iter().any(|r| {
                matches!(
                    r.get("id").and_then(|v| v.as_str()),
                    Some(
                        "https://creativecommons.org/publicdomain/zero/1.0/"
                            | "http://creativecommons.org/publicdomain/zero/1.0/"
                            | "https://creativecommons.org/publicdomain/mark/1.0/"
                            | "http://creativecommons.org/publicdomain/mark/1.0/"
                    )
                )
            })
        });
        let prod = det.get("produced_by");
        let date_label = eng(
            prod.and_then(|p| p.get("timespan"))
                .and_then(|t| t.get("identified_by"))
                .and_then(|v| v.as_array()),
            None,
        );
        let desc = det
            .get("subject_of")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter(|r| {
                        r.get("language")
                            .and_then(|v| v.as_array())
                            .is_some_and(|l| {
                                l.iter()
                                    .any(|x| x.get("id").and_then(|v| v.as_str()) == Some(en))
                            })
                    })
                    .filter_map(|r| {
                        let mut sub = Vec::new();
                        collect_values(r, &mut sub, 0);
                        sub.into_iter()
                            .map(|m| plain(m.get("content"), 1200))
                            .max_by_key(String::len)
                    })
                    .max_by_key(String::len)
                    .unwrap_or_default()
            })
            .unwrap_or_default();
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("rijksmuseum:{id}"),
            provider: "rijksmuseum",
            title: strip_html_plain(&title, 300),
            description: desc,
            source_url: website,
            credit: "Rijksmuseum · Linked Open Data".into(),
            date_label,
            license: if cc0 { "CC0" } else { "reference-only" },
            fetched_at: det_at,
            ..Default::default()
        }) {
            mapped.push(res);
        } else {
            failed += 1;
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "rijksmuseum", status: if failed > 0 { "partial" } else { "ready" }, items, page,
        has_more: page < 9 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Rijksmuseum Linked Open Data의 공개 미술품 메타데이터예요. 이미지 반입 권리가 확인되지 않은 작품은 참고용 링크로만 표시해요.".into(),
    }))
}
