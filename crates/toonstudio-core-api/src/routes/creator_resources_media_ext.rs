#![forbid(unsafe_code)]
//! `creator-resources` 확장 미디어 제공처 (`googlefonts`, `gbif`, `musicbrainz`, `internetarchive`, `metweather`).

mod archive_weather;
mod fonts_gbif;

use serde_json::Value;

use super::creator_resources::{UpstreamClient, UpstreamErr, PAGE_SIZE};
use super::creator_resources_contract::{json_u64, plain, text_of};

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
        "googlefonts" => fonts_gbif::search_google_fonts(query, page, key, client),
        "gbif" => fonts_gbif::search_gbif(query, page, client),
        "musicbrainz" => archive_weather::search_musicbrainz(query, page, client),
        "internetarchive" => archive_weather::search_internetarchive(query, page, client),
        "metweather" => archive_weather::search_metweather(query, page, client),
        _ => Err(UpstreamErr::Other("unsupported")),
    }
}
