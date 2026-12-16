//! `creator-resources` 도서·폰트·생물·음악·아카이브·날씨·지원사업 제공처 (`openlibrary`, `openbd`, `kakao`, `bizinfo`, `googlebooks`, `googlefonts`, `gbif`, `musicbrainz`, `internetarchive`, `metweather`).

use serde_json::Value;

use super::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use super::creator_resources_contract::{
    build_resource, clean_isbn, dedup_items, encode_params, json_u64, parse_deadline, plain,
    search_result_json, text_of, valid_https_url, ResourceDraft, SearchOutcome,
};

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match (host, path) {
        ("www.googleapis.com", "/books/v1/volumes") => {
            json_u64(obj.get("totalItems")).is_some()
                && obj.get("items").is_none_or(|v| v.is_array())
        }

        ("openlibrary.org", _) => {
            (json_u64(obj.get("numFound")).is_some() || json_u64(obj.get("num_found")).is_some())
                && obj.get("docs").is_some_and(|v| v.is_array())
        }
        ("www.bizinfo.go.kr", _) => obj
            .get("jsonArray")
            .is_some_and(|j| j.is_array() || j.get("item").is_some_and(|i| i.is_array())),
        ("dapi.kakao.com", _) => {
            obj.get("documents").is_some_and(|v| v.is_array())
                && obj
                    .get("meta")
                    .and_then(|m| m.get("is_end"))
                    .and_then(|v| v.as_bool())
                    .is_some()
        }
        _ => super::creator_resources_media_ext::valid_json_shape(host, path, val),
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
        "openlibrary" => search_openlibrary(query, page, client),
        "openbd" => search_openbd(query, page, client),
        "kakao" => search_kakao(query, page, key, client),
        "bizinfo" => search_bizinfo(query, page, key, client),
        "googlebooks" => search_google_books(query, page, key, client),
        _ => super::creator_resources_media_ext::search(provider, query, page, key, client),
    }
}

pub(super) fn join_arr(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|e| {
                let s = plain(Some(e), max);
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

fn search_openlibrary(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("q", query),
        ("page", &page.to_string()),
        ("limit", "12"),
        (
            "fields",
            "key,title,author_name,first_publish_year,isbn,language,edition_count,publisher",
        ),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://openlibrary.org/search.json?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("numFound"))
        .or_else(|| json_u64(root.get("num_found")))
        .unwrap_or(0);
    let mut items = Vec::new();
    for item in root
        .get("docs")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[])
        .iter()
        .take(PAGE_SIZE)
    {
        let key = text_of(item.get("key"), 120);
        if !(key.starts_with("/works/") || key.starts_with("/books/"))
            || key.rsplit('/').next().is_none_or(|s| {
                s.is_empty()
                    || !s
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            })
        {
            continue;
        }
        let authors: Vec<String> = item
            .get("author_name")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 100);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(6)
                    .collect()
            })
            .unwrap_or_default();
        let pubs: Vec<String> = item
            .get("publisher")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 120);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(3)
                    .collect()
            })
            .unwrap_or_default();
        let langs: Vec<String> = item
            .get("language")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = text_of(Some(x), 20);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(4)
                    .collect()
            })
            .unwrap_or_default();
        let isbns: Vec<String> = item
            .get("isbn")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = clean_isbn(&text_of(Some(x), 40));
                        (!s.is_empty()).then_some(s)
                    })
                    .take(3)
                    .collect()
            })
            .unwrap_or_default();
        let fy = item
            .get("first_publish_year")
            .and_then(|v| v.as_f64())
            .filter(|n| n.is_finite())
            .map(|n| n.round() as i64);
        let ed = item
            .get("edition_count")
            .and_then(|v| v.as_f64())
            .filter(|n| n.is_finite())
            .map(|n| n.round() as i64);
        let desc = [
            fy.map(|y| format!("초판 {y}")).unwrap_or_default(),
            ed.map(|e| format!("확인 판본 {e}개")).unwrap_or_default(),
            if langs.is_empty() {
                String::new()
            } else {
                format!("언어 {}", langs.join(", "))
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let short_id = key.rsplit('/').next().unwrap_or("");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("openlibrary:{short_id}"),
            provider: "openlibrary",
            title: plain(item.get("title"), 300),
            creator: authors.join(", "),
            description: desc,
            source_url: format!("https://openlibrary.org{key}"),
            credit: pubs.join(", "),
            date_label: fy.map(|y| y.to_string()).unwrap_or_default(),
            isbn: isbns.join(" "),
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            items.push(res);
        }
    }
    Ok(search_result_json(SearchOutcome {
        provider: "openlibrary", status: "ready", items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: None,
        message: "Open Library의 사람 중심 저용량 검색 메타데이터예요. 표지·원문 재배포 권한을 의미하지 않으며 대량 카탈로그 수집에는 공식 데이터 덤프를 사용해야 해요.".into(),
    }))
}

fn search_openbd(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let isbn = clean_isbn(query);
    if isbn.is_empty() || page > 1 {
        return Ok(search_result_json(SearchOutcome {
            provider: "openbd",
            status: "ready",
            items: Vec::new(),
            page,
            has_more: false,
            fetched_at: None,
            total: None,
            message: "openBD는 일본 도서의 ISBN-10 또는 ISBN-13 정확 조회에 사용해요.".into(),
        }));
    }
    let (val, fetched_at) = client.fetch(
        &format!(
            "https://api.openbd.jp/v1/get?{}",
            encode_params(&[("isbn", &isbn)])
        ),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let first = root
        .as_array()
        .and_then(|a| a.first())
        .filter(|v| !v.is_null());
    let Some(raw) = first else {
        return Ok(search_result_json(SearchOutcome {
            provider: "openbd",
            status: "ready",
            items: Vec::new(),
            page,
            has_more: false,
            fetched_at: Some(fetched_at),
            total: None,
            message: "openBD에서 일치하는 일본 도서 판본을 찾지 못했어요.".into(),
        }));
    };
    let s = raw.get("summary");
    let title = plain(s.and_then(|x| x.get("title")), 300);
    let res_isbn = {
        let x = clean_isbn(&text_of(s.and_then(|v| v.get("isbn")), 40));
        if x.is_empty() {
            isbn
        } else {
            x
        }
    };
    let item = if title.is_empty() {
        None
    } else {
        build_resource(ResourceDraft {
            id: format!("openbd:{res_isbn}"),
            provider: "openbd",
            title,
            creator: plain(s.and_then(|x| x.get("author")), 300),
            description: [
                plain(s.and_then(|x| x.get("series")), 200),
                plain(s.and_then(|x| x.get("volume")), 100),
            ]
            .into_iter()
            .filter(|x| !x.is_empty())
            .collect::<Vec<_>>()
            .join(" · "),
            source_url: "https://openbd.jp/".into(),
            credit: plain(s.and_then(|x| x.get("publisher")), 300),
            date_label: plain(s.and_then(|x| x.get("pubdate")), 30),
            isbn: res_isbn,
            license: "book-promotion",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        })
    };
    Ok(search_result_json(SearchOutcome {
        provider: "openbd", status: if item.is_some() { "ready" } else { "partial" },
        items: item.into_iter().collect(), page, has_more: false, fetched_at: Some(fetched_at), total: None,
        message: "openBD의 일본 도서 소개용 서지정보예요. 데이터를 임의로 변경하거나 원본 데이터베이스 형태로 재판매하지 않으며 수정·삭제를 서비스에 반영해야 해요.".into(),
    }))
}

fn search_kakao(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("query", query),
        ("page", &page.to_string()),
        ("size", "12"),
        ("sort", "accuracy"),
    ]);
    let auth = format!("KakaoAK {key}");
    let (val, fetched_at) = client.fetch(
        &format!("https://dapi.kakao.com/v3/search/book?{qs}"),
        &[("Authorization", &auth)],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let docs = root
        .get("documents")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let is_end = root
        .get("meta")
        .and_then(|m| m.get("is_end"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let cap = docs.len().min(PAGE_SIZE);
    let mut items = Vec::new();
    for item in docs.iter().take(PAGE_SIZE) {
        let Some(src) = valid_https_url(
            &text_of(item.get("url"), 2048),
            &["search.daum.net", "book.daum.net", "m.search.daum.net"],
        ) else {
            continue;
        };
        let isbn = text_of(item.get("isbn"), 100);
        let tail = src
            .chars()
            .rev()
            .take(150)
            .collect::<String>()
            .chars()
            .rev()
            .collect::<String>();
        let authors = item
            .get("authors")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .map(|x| text_of(Some(x), 100))
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        if let Some(res) = build_resource(ResourceDraft {
            id: format!(
                "kakao:{}",
                if isbn.is_empty() { tail } else { isbn.clone() }
            ),
            provider: "kakao",
            title: plain(item.get("title"), 300),
            source_url: src,
            description: plain(item.get("contents"), 1200),
            creator: authors,
            credit: text_of(item.get("publisher"), 300),
            date_label: text_of(item.get("datetime"), 10),
            isbn,
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            items.push(res);
        }
    }
    Ok(search_result_json(SearchOutcome {
        provider: "kakao", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: !is_end && page < 20, fetched_at: Some(fetched_at), total: None,
        message: "카카오 도서 검색 메타데이터예요. 표지·본문 재배포 또는 각색 권한을 제공하지 않으며, 같은 제목을 같은 작품으로 자동 병합하지 않아요.".into(),
    }))
}

fn search_bizinfo(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("crtfcKey", key),
        ("dataType", "json"),
        ("searchCnt", "100"),
        ("pageUnit", "100"),
        ("pageIndex", "1"),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do?{qs}"),
        &[],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let arr = root
        .get("jsonArray")
        .and_then(|j| {
            j.as_array()
                .or_else(|| j.get("item").and_then(|i| i.as_array()))
        })
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let terms: Vec<String> = query
        .to_lowercase()
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let mut mapped = Vec::new();
    for item in arr.iter().take(100) {
        let title = plain(item.get("pblancNm").or_else(|| item.get("title")), 300);
        let desc = plain(
            item.get("bsnsSumryCn").or_else(|| item.get("description")),
            1200,
        );
        let tags = plain(item.get("hashTags"), 300);
        let hay = format!("{title} {desc} {tags}").to_lowercase();
        if !terms.iter().all(|t| hay.contains(t)) {
            continue;
        }
        let raw_link = text_of(item.get("pblancUrl").or_else(|| item.get("link")), 2048);
        let src = if raw_link.starts_with('/') && !raw_link.starts_with("//") {
            format!("https://www.bizinfo.go.kr{raw_link}")
        } else {
            raw_link
        };
        let period = text_of(
            item.get("reqstBeginEndDe").or_else(|| item.get("reqstDt")),
            100,
        );
        let id_tail = text_of(item.get("pblancId").or_else(|| item.get("seq")), 100);
        let elig = text_of(item.get("trgetNm"), 300);
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("bizinfo:{id_tail}"),
            provider: "bizinfo",
            title,
            description: desc,
            source_url: src,
            creator: text_of(item.get("jrsdInsttNm").or_else(|| item.get("author")), 300),
            credit: text_of(item.get("excInsttNm"), 500),
            date_label: period.clone(),
            deadline: parse_deadline(&period),
            eligibility: if elig.is_empty() {
                "신청자격 원문 확인".into()
            } else {
                elig
            },
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let unique = dedup_items(mapped);
    let off = (page - 1) * PAGE_SIZE;
    let items: Vec<Value> = unique.iter().skip(off).take(PAGE_SIZE).cloned().collect();
    Ok(search_result_json(SearchOutcome {
        provider: "bizinfo", status: "ready", items, page, has_more: unique.len() > page * PAGE_SIZE,
        fetched_at: Some(fetched_at), total: None,
        message: "기업마당 최근 최대 100건 안에서 검색해요. 전체 웹툰 공모전 목록이 아니에요. 접수 상태·정확한 마감 시간·신청 자격은 원문에서 확인하세요.".into(),
    }))
}

fn search_google_books(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("q", query),
        ("startIndex", &((page - 1) * PAGE_SIZE).to_string()),
        ("maxResults", "12"),
        ("projection", "lite"),
        ("orderBy", "relevance"),
        ("printType", "books"),
    ]);
    let (val, fetched_at) = client.fetch(
        &format!("https://www.googleapis.com/books/v1/volumes?{qs}"),
        &[("X-Goog-Api-Key", key)],
        UpstreamBody::Json,
    )?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let total = json_u64(root.get("totalItems")).unwrap_or(0);
    let rows = root
        .get("items")
        .and_then(|v| v.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.iter().take(PAGE_SIZE) {
        let id = text_of(item.get("id"), 128);
        if id.is_empty()
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            continue;
        }
        let info = item.get("volumeInfo");
        let authors: Vec<String> = info
            .and_then(|i| i.get("authors"))
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 100);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(8)
                    .collect()
            })
            .unwrap_or_default();
        let cats: Vec<String> = info
            .and_then(|i| i.get("categories"))
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = plain(Some(x), 100);
                        (!s.is_empty()).then_some(s)
                    })
                    .take(6)
                    .collect()
            })
            .unwrap_or_default();
        let isbns: Vec<String> = info
            .and_then(|i| i.get("industryIdentifiers"))
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let s = clean_isbn(&text_of(x.get("identifier"), 32));
                        (!s.is_empty()).then_some(s)
                    })
                    .take(4)
                    .collect()
            })
            .unwrap_or_default();
        let pages = info
            .and_then(|i| i.get("pageCount"))
            .and_then(|v| v.as_u64())
            .filter(|&n| n > 0)
            .map(|n| format!("{n}쪽"))
            .unwrap_or_default();
        let lang = text_of(info.and_then(|i| i.get("language")), 20);
        let desc = [
            plain(info.and_then(|i| i.get("description")), 850),
            if cats.is_empty() {
                String::new()
            } else {
                format!("분류 {}", cats.join(", "))
            },
            pages,
            if lang.is_empty() {
                String::new()
            } else {
                format!("언어 {lang}")
            },
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("googlebooks:{id}"),
            provider: "googlebooks",
            title: plain(info.and_then(|i| i.get("title")), 300),
            creator: authors.join(", "),
            description: desc,
            source_url: format!(
                "https://books.google.com/books?{}",
                encode_params(&[("id", &id)])
            ),
            credit: plain(info.and_then(|i| i.get("publisher")), 300),
            date_label: plain(info.and_then(|i| i.get("publishedDate")), 40),
            isbn: isbns.join(" "),
            license: "metadata-only",
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "googlebooks", status: if items.len() < cap { "partial" } else { "ready" }, items, page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64, fetched_at: Some(fetched_at), total: Some(total),
        message: "Google Books의 판본 발견용 메타데이터예요. 표지·미리보기·본문의 재배포 또는 각색 권한을 뜻하지 않으며, 정확한 판본과 이용조건은 원문에서 확인하세요.".into(),
    }))
}
