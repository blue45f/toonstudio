//! `creator-resources` 한국 공공데이터(kheritage·neis·tourapi·korean) & 국제 문화유산·백과(smithsonian·wikimedia·europeana·dpla).

use serde_json::Value;

use super::creator_resources::{UpstreamBody, UpstreamClient, UpstreamErr, UpstreamVal, PAGE_SIZE};
use super::creator_resources_contract::{
    build_resource, dedup_items, encode_params, plain, search_result_json, text_of, ResourceDraft,
    SearchOutcome,
};
use super::creator_resources_locale::strip_html_plain;

pub(super) fn clean_query_intl(q: &str) -> String {
    q.replace(['\r', '\n', '\t'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(80)
        .collect()
}

fn decode_once_percent(raw: &str) -> String {
    if !raw.contains('%') {
        return raw.to_string();
    }
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

fn xml_all_blocks<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut blocks = Vec::new();
    let mut pos = 0;
    while let Some(start_rel) = xml[pos..].find(&open) {
        let tag_start = pos + start_rel;
        let after_open = tag_start + open.len();
        let Some(next_ch) = xml[after_open..].chars().next() else {
            break;
        };
        if !matches!(next_ch, '>' | ' ' | '\t' | '\r' | '\n') {
            pos = after_open;
            continue;
        }
        let Some(gt_rel) = xml[after_open..].find('>') else {
            break;
        };
        let content_start = after_open + gt_rel + 1;
        let Some(end_rel) = xml[content_start..].find(&close) else {
            break;
        };
        blocks.push(&xml[content_start..content_start + end_rel]);
        pos = content_start + end_rel + close.len();
        if blocks.len() >= 100 {
            break;
        }
    }
    blocks
}

fn xml_leaf(block: &str, tag: &str) -> String {
    let Some(raw) = xml_all_blocks(block, tag).into_iter().next() else {
        return String::new();
    };
    let trimmed = raw.trim();
    let unwrapped = if let Some(inner) = trimmed.strip_prefix("<![CDATA[") {
        inner.strip_suffix("]]>").unwrap_or(inner)
    } else {
        trimmed
    };
    strip_html_plain(unwrapped, 1200)
}

pub(super) fn valid_xml_shape(host: &str, path: &str, xml: &str) -> bool {
    if xml.len() > 2 * 1024 * 1024 {
        return false;
    }
    if host == "khs.go.kr" && path == "/cha/SearchKindOpenapiList.do" {
        let Some(result) = xml_all_blocks(xml, "result").into_iter().next() else {
            return false;
        };
        let total = xml_leaf(result, "totalCnt");
        let Ok(cnt) = total.parse::<u64>() else {
            return false;
        };
        return cnt == 0 || !xml_all_blocks(result, "item").is_empty();
    }
    if host == "open.neis.go.kr" && path == "/hub/schoolInfo" {
        if let Some(school) = xml_all_blocks(xml, "schoolInfo").into_iter().next() {
            let code = xml_leaf(school, "CODE");
            let cnt_str = xml_leaf(school, "list_total_count");
            let Ok(cnt) = cnt_str.parse::<u64>() else {
                return false;
            };
            return code == "INFO-000" && (cnt == 0 || !xml_all_blocks(school, "row").is_empty());
        }
        return xml_leaf(xml, "CODE") == "INFO-200";
    }
    false
}

pub(super) fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    match host {
        "open.neis.go.kr" => {
            obj.get("schoolInfo").and_then(|v| v.as_array()).is_some()
                || obj
                    .get("RESULT")
                    .and_then(|r| r.get("CODE"))
                    .and_then(|v| v.as_str())
                    == Some("INFO-200")
        }
        "apis.data.go.kr" => {
            let resp = obj.get("response");
            let code = resp
                .and_then(|r| r.get("header"))
                .and_then(|h| h.get("resultCode"))
                .and_then(|v| v.as_str());
            let total = resp
                .and_then(|r| r.get("body"))
                .and_then(|b| b.get("totalCount"));
            code == Some("0000") && total.is_some()
        }
        "stdict.korean.go.kr" => {
            let ch = obj.get("channel");
            let total = ch.and_then(|c| c.get("total")).and_then(|v| v.as_u64());
            let items = ch.and_then(|c| c.get("item"));
            total.is_some_and(|n| n == 0 || items.is_some_and(|i| i.is_array() || i.is_object()))
        }
        _ => super::creator_resources_heritage::valid_json_shape(host, path, val),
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
        "kheritage" => search_kheritage(query, page, client),
        "neis" => search_neis(query, page, key, client),
        "tourapi" => search_tourapi(query, page, key, client),
        "korean" => search_korean_dict(query, page, key, client),
        _ => super::creator_resources_heritage::search(provider, query, page, key, client),
    }
}

fn search_kheritage(
    query: &str,
    page: usize,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("pageUnit", "12"),
        ("pageIndex", &page.to_string()),
        ("ccbaMnm1", query),
    ]);
    let url = format!("https://khs.go.kr/cha/SearchKindOpenapiList.do?{qs}");
    let (val, fetched_at) =
        client.fetch(&url, &[("User-Agent", "ToonStudio/1.0")], UpstreamBody::Xml)?;
    let UpstreamVal::Xml(xml) = val else {
        return Err(UpstreamErr::Other("xml"));
    };
    let result = xml_all_blocks(&xml, "result")
        .into_iter()
        .next()
        .unwrap_or("");
    let total: u64 = xml_leaf(result, "totalCnt").parse().unwrap_or(0);
    let candidates = xml_all_blocks(result, "item");
    let cap = candidates.len().min(PAGE_SIZE);
    let mut items = Vec::new();
    for block in candidates.into_iter().take(PAGE_SIZE) {
        let kind = xml_leaf(block, "ccbaKdcd");
        let prov = xml_leaf(block, "ccbaCtcd");
        let num = xml_leaf(block, "ccbaAsno");
        let title = xml_leaf(block, "ccbaMnm1");
        if kind.len() != 2
            || prov.len() != 2
            || num.is_empty()
            || num.len() > 32
            || !kind.bytes().all(|b| b.is_ascii_digit())
            || !prov.bytes().all(|b| b.is_ascii_digit())
            || !num.bytes().all(|b| b.is_ascii_digit())
            || title.is_empty()
        {
            continue;
        }
        let region = [xml_leaf(block, "ccbaCtcdNm"), xml_leaf(block, "ccsiName")]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        let (lon, lat) = (xml_leaf(block, "longitude"), xml_leaf(block, "latitude"));
        let coords = if !lon.is_empty() && !lat.is_empty() {
            format!("좌표 {lat}, {lon}")
        } else {
            String::new()
        };
        let desc = [
            xml_leaf(block, "ccmaName"),
            xml_leaf(block, "ccbaMnm2"),
            region,
            coords,
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let dt_qs = encode_params(&[("ccbaKdcd", &kind), ("ccbaAsno", &num), ("ccbaCtcd", &prov)]);
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("kheritage:{kind}-{prov}-{num}"),
            provider: "kheritage",
            title,
            creator: xml_leaf(block, "ccbaAdmin"),
            description: desc,
            source_url: format!("https://khs.go.kr/cha/SearchKindOpenapiDt.do?{dt_qs}"),
            credit: "국가유산청 국가유산 Open API".into(),
            date_label: xml_leaf(block, "regDt").chars().take(10).collect(),
            license: "metadata-only",
            rights_statement: "메타데이터·원문 링크 전용 · 미디어와 예문은 개별 권리 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            items.push(res);
        }
    }
    Ok(search_result_json(SearchOutcome {
        provider: "kheritage",
        status: if items.len() == cap { "ready" } else { "partial" },
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: "국가유산청 공식 Open API의 국가유산 명칭·분류·지역·관리기관·좌표 메타데이터예요. 사진·해설·2차 저작물의 공공누리 유형은 상세 원문에서 따로 확인하세요.".into(),
    }))
}

fn search_neis(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let qs = encode_params(&[
        ("KEY", key),
        ("Type", "xml"),
        ("pIndex", &page.to_string()),
        ("pSize", "12"),
        ("SCHUL_NM", query),
    ]);
    let url = format!("https://open.neis.go.kr/hub/schoolInfo?{qs}");
    let (val, fetched_at) = client.fetch(&url, &[("Accept", "*/*")], UpstreamBody::Xml)?;
    let UpstreamVal::Xml(xml) = val else {
        return Err(UpstreamErr::Other("xml"));
    };
    let school = xml_all_blocks(&xml, "schoolInfo")
        .into_iter()
        .next()
        .unwrap_or("");
    let total: u64 = xml_leaf(school, "list_total_count").parse().unwrap_or(0);
    let rows = xml_all_blocks(school, "row");
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for row in rows.into_iter().take(PAGE_SIZE) {
        let office = xml_leaf(row, "ATPT_OFCDC_SC_CODE");
        let code = xml_leaf(row, "SD_SCHUL_CODE");
        let is_id = |s: &str, max: usize| {
            !s.is_empty()
                && s.len() <= max
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        };
        if !is_id(&office, 20) || !is_id(&code, 30) {
            continue;
        }
        let desc = [
            xml_leaf(row, "SCHUL_KND_SC_NM"),
            xml_leaf(row, "FOND_SC_NM"),
            xml_leaf(row, "ORG_RDNMA"),
            xml_leaf(row, "COEDU_SC_NM"),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("neis:{office}-{code}"),
            provider: "neis",
            title: xml_leaf(row, "SCHUL_NM"),
            creator: xml_leaf(row, "ATPT_OFCDC_SC_NM"),
            description: desc,
            source_url: "https://www.schoolinfo.go.kr/ei/ss/Pneiss_b01_s0.do".into(),
            credit: "교육부·한국교육학술정보원 NEIS".into(),
            date_label: xml_leaf(row, "FOND_YMD").chars().take(10).collect(),
            license: "metadata-only",
            rights_statement: "메타데이터·원문 링크 전용 · 미디어와 예문은 개별 권리 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "neis",
        status: if items.len() == cap { "ready" } else { "partial" },
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: "NEIS 학교 기본정보 메타데이터예요. 학교물 설정의 실제 학사일정·시간표·행사는 학교와 교육청의 최신 공지를 다시 확인하세요.".into(),
    }))
}

fn value_rows(v: Option<&Value>) -> Vec<&Value> {
    match v {
        Some(Value::Array(arr)) => arr.iter().collect(),
        Some(Value::Object(_)) => vec![v.unwrap()],
        _ => Vec::new(),
    }
}

fn search_tourapi(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let decoded_key = decode_once_percent(key);
    let qs = encode_params(&[
        ("serviceKey", &decoded_key),
        ("MobileOS", "ETC"),
        ("MobileApp", "ToonStudio"),
        ("_type", "json"),
        ("arrange", "A"),
        ("numOfRows", "12"),
        ("pageNo", &page.to_string()),
        ("keyword", query),
    ]);
    let url = format!("https://apis.data.go.kr/B551011/KorService2/searchKeyword2?{qs}");
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let body = root.get("response").and_then(|r| r.get("body"));
    let total = body
        .and_then(|b| b.get("totalCount"))
        .and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        })
        .unwrap_or(0);
    let rows = value_rows(
        body.and_then(|b| b.get("items"))
            .and_then(|i| i.get("item")),
    );
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.into_iter().take(PAGE_SIZE) {
        let id = text_of(item.get("contentid"), 40);
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let title = plain(item.get("title"), 300);
        let kw = if title.is_empty() {
            query.to_string()
        } else {
            title.clone()
        };
        let (mx, my, c1) = (
            text_of(item.get("mapx"), 40),
            text_of(item.get("mapy"), 40),
            plain(item.get("cat1"), 40),
        );
        let coords = if !mx.is_empty() && !my.is_empty() {
            format!("좌표 {my}, {mx}")
        } else {
            String::new()
        };
        let cat = if !c1.is_empty() {
            format!(
                "분류 {c1} / {} / {}",
                plain(item.get("cat2"), 40),
                plain(item.get("cat3"), 40)
            )
        } else {
            String::new()
        };
        let desc = [
            plain(item.get("addr1"), 500),
            plain(item.get("addr2"), 300),
            plain(item.get("tel"), 200),
            coords,
            cat,
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let src = format!(
            "https://korean.visitkorea.or.kr/search/search_list.do?{}",
            encode_params(&[("keyword", &kw)])
        );
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("tourapi:{id}"),
            provider: "tourapi",
            title,
            creator: "한국관광공사".into(),
            description: desc,
            source_url: src,
            credit: "한국관광공사 TourAPI".into(),
            date_label: plain(item.get("modifiedtime"), 8),
            license: "metadata-only",
            rights_statement: "메타데이터·원문 링크 전용 · 미디어와 예문은 개별 권리 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "tourapi",
        status: if items.len() == cap { "ready" } else { "partial" },
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: "한국관광공사 TourAPI의 장소·주소·좌표 메타데이터예요. 영업·행사·접근 정보와 사진 이용조건은 공식 원문에서 다시 확인하세요.".into(),
    }))
}

fn search_korean_dict(
    query: &str,
    page: usize,
    key: &str,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    let start = ((page - 1) * PAGE_SIZE + 1).to_string();
    let qs = encode_params(&[
        ("key", key),
        ("q", query),
        ("req_type", "json"),
        ("start", &start),
        ("num", "12"),
        ("advanced", "y"),
    ]);
    let url = format!("https://stdict.korean.go.kr/api/search.do?{qs}");
    let (val, fetched_at) = client.fetch(&url, &[], UpstreamBody::Json)?;
    let UpstreamVal::Json(root) = val else {
        return Err(UpstreamErr::Other("json"));
    };
    let ch = root.get("channel");
    let total = ch
        .and_then(|c| c.get("total"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let rows = value_rows(ch.and_then(|c| c.get("item")));
    let cap = rows.len().min(PAGE_SIZE);
    let mut mapped = Vec::new();
    for item in rows.into_iter().take(PAGE_SIZE) {
        let code = text_of(item.get("target_code"), 40);
        if code.is_empty() || !code.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let def = value_rows(item.get("sense"))
            .into_iter()
            .find_map(|s| {
                let d = plain(s.get("definition"), 800);
                (!d.is_empty()).then_some(d)
            })
            .unwrap_or_default();
        let desc = [plain(item.get("pos"), 100), def]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        let src = format!(
            "https://stdict.korean.go.kr/search/searchView.do?{}",
            encode_params(&[("word_no", &code), ("searchKeywordTo", "3")])
        );
        if let Some(res) = build_resource(ResourceDraft {
            id: format!("korean:{code}"),
            provider: "korean",
            title: plain(item.get("word"), 300),
            creator: "국립국어원".into(),
            description: desc,
            source_url: src,
            credit: "국립국어원 표준국어대사전".into(),
            license: "metadata-only",
            rights_statement: "메타데이터·원문 링크 전용 · 미디어와 예문은 개별 권리 확인".into(),
            terms_reviewed_at: "2026-09-25".into(),
            fetched_at: fetched_at.clone(),
            ..Default::default()
        }) {
            mapped.push(res);
        }
    }
    let items = dedup_items(mapped);
    Ok(search_result_json(SearchOutcome {
        provider: "korean",
        status: if items.len() == cap { "ready" } else { "partial" },
        items,
        page,
        has_more: page < 20 && total > (page * PAGE_SIZE) as u64,
        fetched_at: Some(fetched_at),
        total: Some(total),
        message: "국립국어원 표준국어대사전의 표제어·품사·뜻풀이 메타데이터예요. 사전 예문을 작품 대사로 복제하지 않고 말투·용어 조사 근거로 사용하세요.".into(),
    }))
}
