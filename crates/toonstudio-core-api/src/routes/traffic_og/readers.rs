#![forbid(unsafe_code)]
//! `/api/og` 공개 메타데이터 리더 (`CatalogStore` + PG17 직접 읽기 전용 어댑터).
//!
//! - 인증·권한·미존재(`NotFound | Forbidden | BadRequest | Unauthorized`)는 `Ok(None)`(균일 404)으로 숨긴다.
//! - DB/카탈로그 준비 전·일시 장애는 `Err(OgReadError::Unavailable)`(503 + `Retry-After: 60`)로 전달한다.
//! - 창작 작품(`creator_work`) 조회는 전체 `doc` 대신 `doc->'publication'`만 투영해 비공개 필드를 격리한다.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::render::{OgReadError, OgReaders};
use crate::catalog_store::CatalogStore;
use crate::pg_rw::{
    collab_hiring, community, creator, creator_marketplace, promotion, PgRwError, PgRwPool,
};

const SELECT_CREATOR_WORK_FOR_OG_RO_SQL: &str = r#"SELECT w."id"::text, w."title"::text, w."description"::text, w."cover"::text, w."tags", w."status"::text, w."hidden"::bool, (w."doc"->'publication'), to_char(w."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, p."state"::text, p."visibility"::text FROM public."creator_work" AS w INNER JOIN public."user" AS u ON u."id" = w."userId" LEFT JOIN public."creator_work_publication" AS p ON p."workId" = w."id" WHERE w."id" = $1::text AND w."deletedAt" IS NULL AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

fn map_pg_og_result(res: Result<Value, PgRwError>) -> Result<Option<Value>, OgReadError> {
    match res {
        Ok(v) => Ok(Some(v)),
        Err(
            PgRwError::NotFound(_)
            | PgRwError::Forbidden(_)
            | PgRwError::BadRequest(_)
            | PgRwError::Unauthorized(_),
        ) => Ok(None),
        Err(
            PgRwError::Unavailable(_)
            | PgRwError::InvalidConfig(_)
            | PgRwError::Conflict { .. }
            | PgRwError::RateLimited(_),
        ) => Err(OgReadError::Unavailable),
    }
}

fn read_catalog_title_checked(
    catalog: &CatalogStore,
    catalog_file: Option<&str>,
    identifier: &str,
) -> Result<Option<Value>, OgReadError> {
    catalog.snapshot_read(catalog_file, |snap| {
        if snap.source == "empty" {
            return Err(OgReadError::Unavailable);
        }
        let Some(&idx) = snap.by_id.get(identifier) else {
            return Ok(None);
        };
        let Some(title) = snap.titles.get(idx) else {
            return Ok(None);
        };
        Ok(Some(json!({
            "slug": title.slug,
            "title": title.title,
            "synopsis": title.synopsis,
            "coverImage": title.cover_image,
            "ageRating": title.age_rating,
            "author": title.author,
            "genres": title.genres,
            "releaseYear": title.release_year,
            "stats": {
                "ratingCount": title.stats.rating_count,
                "ratingAvg": title.stats.rating_avg,
            },
        })))
    })
}

fn read_catalog_author_checked(
    catalog: &CatalogStore,
    catalog_file: Option<&str>,
    name: &str,
) -> Result<Option<Value>, OgReadError> {
    catalog.snapshot_read(catalog_file, |snap| {
        if snap.source == "empty" {
            return Err(OgReadError::Unavailable);
        }
        let Some(idxs) = snap.by_author.get(name) else {
            return Ok(None);
        };
        if idxs.is_empty() {
            return Ok(None);
        }
        let mut works = Vec::with_capacity(idxs.len());
        let mut genre_set = BTreeSet::new();
        for &idx in idxs {
            if let Some(t) = snap.titles.get(idx as usize) {
                works.push(json!({ "coverImage": t.cover_image }));
                genre_set.extend(t.genres.iter().map(|g| g.as_str()));
            }
        }
        let genres: Vec<String> = genre_set.into_iter().take(6).map(str::to_string).collect();
        if works.is_empty() {
            return Ok(None);
        }
        Ok(Some(json!({
            "author": name,
            "genres": genres,
            "works": works,
        })))
    })
}

fn read_creator_work_for_og(pool: &PgRwPool, id: &str) -> Result<Option<Value>, OgReadError> {
    let wid = id.trim().to_string();
    if wid.is_empty() || wid.chars().count() > 160 || wid.contains('\0') {
        return Ok(None);
    }
    let res = pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(SELECT_CREATOR_WORK_FOR_OG_RO_SQL, &[&wid])
                .await
                .map_err(|_| PgRwError::Unavailable("og creator work query failed".into()))?
            else {
                return Err(PgRwError::NotFound("not_found".into()));
            };
            let decode = |_| PgRwError::Unavailable("og creator work decode failed".into());
            let status: String = row.try_get(5).map_err(decode)?;
            let hidden: bool = row.try_get(6).map_err(decode)?;
            let pub_state: Option<String> = row.try_get(10).map_err(decode)?;
            let pub_vis: Option<String> = row.try_get(11).map_err(decode)?;
            if status != "published"
                || hidden
                || pub_state.as_deref().is_some_and(|s| s != "published")
                || pub_vis.as_deref() == Some("private")
            {
                return Err(PgRwError::NotFound("not_found".into()));
            }
            let publication: Option<Value> = row.try_get(7).map_err(decode)?;
            let doc = match publication {
                Some(p) => json!({ "publication": p }),
                None => crate::http_types::json_empty_object(),
            };
            let author_name: Option<String> = row.try_get(9).map_err(decode)?;
            Ok(json!({
                "id": row.try_get::<_, String>(0).map_err(decode)?,
                "title": row.try_get::<_, String>(1).map_err(decode)?,
                "description": row.try_get::<_, String>(2).map_err(decode)?,
                "cover": row.try_get::<_, String>(3).map_err(decode)?,
                "tags": row.try_get::<_, Value>(4).map_err(decode)?,
                "status": status,
                "doc": doc,
                "createdAt": row.try_get::<_, Option<String>>(8).map_err(decode)?,
                "author": { "name": author_name.unwrap_or_default() },
            }))
        })
    });
    map_pg_og_result(res)
}

pub struct CatalogOnlyOgReaders<'a> {
    pub catalog: &'a CatalogStore,
    pub catalog_file: Option<&'a str>,
}

impl OgReaders for CatalogOnlyOgReaders<'_> {
    fn read_title(&self, identifier: &str) -> Result<Option<Value>, OgReadError> {
        read_catalog_title_checked(self.catalog, self.catalog_file, identifier)
    }
    fn read_market_resource(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_catalog_author(&self, name: &str) -> Result<Option<Value>, OgReadError> {
        read_catalog_author_checked(self.catalog, self.catalog_file, name)
    }
    fn read_creator_profile(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_creator_work(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_creator_series(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_community_post(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_community_cafe(&self, _slug: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_collaboration_post(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
    fn read_promotion_post(&self, _id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(None)
    }
}

pub struct Pg17OgReaders<'a> {
    pub catalog: &'a CatalogStore,
    pub catalog_file: Option<&'a str>,
    pub pool: &'a PgRwPool,
}

impl OgReaders for Pg17OgReaders<'_> {
    fn read_title(&self, identifier: &str) -> Result<Option<Value>, OgReadError> {
        read_catalog_title_checked(self.catalog, self.catalog_file, identifier)
    }
    fn read_market_resource(&self, identifier: &str) -> Result<Option<Value>, OgReadError> {
        match creator_marketplace::catalog::get_resource_by_id(self.pool, identifier, None) {
            Ok(opt) => Ok(opt),
            Err(PgRwError::BadRequest(_) | PgRwError::NotFound(_) | PgRwError::Forbidden(_)) => {
                Ok(None)
            }
            Err(_) => Err(OgReadError::Unavailable),
        }
    }
    fn read_catalog_author(&self, name: &str) -> Result<Option<Value>, OgReadError> {
        read_catalog_author_checked(self.catalog, self.catalog_file, name)
    }
    fn read_creator_profile(&self, user_id: &str) -> Result<Option<Value>, OgReadError> {
        let Some(p) = map_pg_og_result(creator::works_and_revisions::get_public_creator_profile(
            self.pool, user_id,
        ))?
        else {
            return Ok(None);
        };
        let display_name = p
            .get("displayName")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .or_else(|| p.get("authorName").and_then(Value::as_str))
            .unwrap_or("");
        Ok(Some(json!({
            "id": p.get("userId").or_else(|| p.get("id")).cloned().unwrap_or(Value::Null),
            "name": display_name,
            "bio": p.get("profile").cloned().unwrap_or(Value::Null),
            "avatar": p.get("avatar").cloned().unwrap_or(Value::Null),
        })))
    }
    fn read_creator_work(&self, id: &str) -> Result<Option<Value>, OgReadError> {
        read_creator_work_for_og(self.pool, id)
    }
    fn read_creator_series(&self, id: &str) -> Result<Option<Value>, OgReadError> {
        map_pg_og_result(creator::series_and_directory::get_series_detail(self.pool, id, None))
    }
    fn read_community_post(&self, id: &str) -> Result<Option<Value>, OgReadError> {
        map_pg_og_result(community::posts::get_post(self.pool, id, None))
    }
    fn read_community_cafe(&self, slug: &str) -> Result<Option<Value>, OgReadError> {
        map_pg_og_result(community::cafes::get_cafe(self.pool, slug, None))
    }
    fn read_collaboration_post(&self, id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(
            map_pg_og_result(collab_hiring::posts::get_post(self.pool, id, None))?
                .and_then(|v| v.get("post").cloned()),
        )
    }
    fn read_promotion_post(&self, id: &str) -> Result<Option<Value>, OgReadError> {
        Ok(
            map_pg_og_result(promotion::get_post_detail(self.pool, id, None))?
                .and_then(|v| v.get("post").cloned()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_no_secret_projection, assert_sequential_placeholders,
    };

    #[test]
    fn og_creator_work_sql_is_lock_free_naive_utc_safe_and_omits_full_doc() {
        assert_no_runtime_ddl(SELECT_CREATOR_WORK_FOR_OG_RO_SQL);
        assert_lock_free_read_sql(SELECT_CREATOR_WORK_FOR_OG_RO_SQL);
        assert_naive_utc_join_safe(SELECT_CREATOR_WORK_FOR_OG_RO_SQL);
        assert_sequential_placeholders(SELECT_CREATOR_WORK_FOR_OG_RO_SQL, 1);
        assert_no_secret_projection(SELECT_CREATOR_WORK_FOR_OG_RO_SQL, &["payoutHandle"]);
        assert!(SELECT_CREATOR_WORK_FOR_OG_RO_SQL.contains(r#"(w."doc"->'publication')"#));
        assert!(!SELECT_CREATOR_WORK_FOR_OG_RO_SQL.contains(r#"w."doc","#));
    }

    #[test]
    fn maps_visibility_errors_to_404_and_db_failures_to_503() {
        for err in [
            PgRwError::NotFound("x".into()),
            PgRwError::Forbidden("x".into()),
            PgRwError::BadRequest("x".into()),
            PgRwError::Unauthorized("x".into()),
        ] {
            assert_eq!(map_pg_og_result(Err(err)), Ok(None));
        }
        for err in [
            PgRwError::Unavailable("down".into()),
            PgRwError::InvalidConfig("bad".into()),
            PgRwError::RateLimited("slow".into()),
        ] {
            assert_eq!(map_pg_og_result(Err(err)), Err(OgReadError::Unavailable));
        }
    }
}
