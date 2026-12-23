#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 소셜 Accept 협상·자격 검증·댓글/후기 투영 빌더.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use super::commerce_and_projection::load_verified_purchasers;
use super::resources_catalog::{find_public_visible_resource, publisher_ids_for_resource};
use super::review_attachments::public_attachments_for_reviews;
use super::starter_catalog::starter_publisher_profile;
use super::types::{
    package_thread_id, placement_priority, studio_confirmable_kind, MarketCommentRecord,
    MarketReviewRecord, ResourceReleaseRecord, COMMENT_PAGE_SIZE, PURCHASE_VERIFICATION_MEDIA_TYPE,
    REVIEW_CURATION_MEDIA_TYPE, REVIEW_PAGE_SIZE, REVIEW_PHOTO_MEDIA_TYPE,
};
use super::{CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

#[derive(Debug, Default, Clone, Copy)]
pub struct SocialRepresentation {
    pub include_purchase_verification: bool,
    pub include_review_photos: bool,
    pub include_review_curation: bool,
}

fn accepts_media_type(accept: Option<&str>, expected: &str) -> bool {
    let Some(raw) = accept else {
        return false;
    };
    raw.split(',').any(|entry| {
        let mut parts = entry.trim().split(';');
        let media = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        if media != expected {
            return false;
        }
        let q_params: Vec<&str> = parts
            .map(str::trim)
            .filter(|p| {
                p.to_ascii_lowercase()
                    .strip_prefix('q')
                    .is_some_and(|rest| rest.trim_start().starts_with('='))
            })
            .collect();
        if q_params.is_empty() {
            return true;
        }
        if q_params.len() != 1 {
            return false;
        }
        q_params[0]
            .split_once('=')
            .and_then(|(_, v)| v.trim().parse::<f64>().ok())
            .is_some_and(|q| q > 0.0 && q <= 1.0)
    })
}

pub fn negotiate_representation(req: &HttpRequest) -> SocialRepresentation {
    let accept = req.single_header("accept");
    SocialRepresentation {
        include_purchase_verification: accepts_media_type(accept, PURCHASE_VERIFICATION_MEDIA_TYPE),
        include_review_photos: accepts_media_type(accept, REVIEW_PHOTO_MEDIA_TYPE),
        include_review_curation: accepts_media_type(accept, REVIEW_CURATION_MEDIA_TYPE),
    }
}

pub fn set_vary_accept(res: &mut HttpResponse) {
    res.set_header("Vary", "Accept");
}

#[derive(Debug, Clone)]
pub struct MembershipEvidence {
    pub membership: &'static str,
    pub studio_install_verified: bool,
    pub last_confirmed_version: Option<String>,
}

pub fn collect_membership_evidence(
    ledger: &CreatorMarketplaceLedger,
    resource: &ResourceReleaseRecord,
    user_ids: &HashSet<String>,
) -> HashMap<String, MembershipEvidence> {
    let mut out = HashMap::new();
    for item in ledger.library_items.values() {
        if !user_ids.contains(&item.user_id)
            || item.publisher_id.as_deref() != Some(resource.publisher_id.as_str())
            || item.package_id != resource.package_id
        {
            continue;
        }
        let verified =
            item.last_confirmed_at_ms.is_some() && item.last_confirmed_resource_version.is_some();
        out.insert(
            item.user_id.clone(),
            MembershipEvidence {
                membership: if item.archived_at_ms.is_some() {
                    "archived"
                } else {
                    "active"
                },
                studio_install_verified: verified,
                last_confirmed_version: item.last_confirmed_resource_version.clone(),
            },
        );
    }
    out
}

pub fn assert_review_eligible(
    ledger: &CreatorMarketplaceLedger,
    resource: &ResourceReleaseRecord,
    user_id: &str,
) -> Result<(&'static str, Option<String>), ApiError> {
    if resource.publisher_id == user_id {
        return Err(ApiError::forbidden(
            "배급자는 자신의 리소스를 평가할 수 없어요.",
        ));
    }
    let mut ids = HashSet::new();
    ids.insert(user_id.to_string());
    let evidence = collect_membership_evidence(ledger, resource, &ids);
    let Some(mem) = evidence.get(user_id) else {
        return Err(ApiError::forbidden(
            "계정 라이브러리에 리소스를 추가한 뒤 평가할 수 있어요.",
        ));
    };
    if mem.studio_install_verified {
        return Ok(("studio", mem.last_confirmed_version.clone()));
    }
    if studio_confirmable_kind(&resource.kind) {
        return Err(ApiError::forbidden(
            "Studio에서 설치를 완료한 뒤 평가할 수 있어요.",
        ));
    }
    Ok(("library", None))
}

fn author_badge(
    user_id: &str,
    resource: &ResourceReleaseRecord,
    evidence: &HashMap<String, MembershipEvidence>,
) -> &'static str {
    if user_id == resource.publisher_id {
        return "publisher";
    }
    match evidence.get(user_id) {
        Some(ev) if ev.studio_install_verified => "studio-verified",
        Some(_) => "library-member",
        None => "member",
    }
}

pub fn project_author(
    user_id: &str,
    profiles: &Profiles,
    resource: &ResourceReleaseRecord,
    evidence: &HashMap<String, MembershipEvidence>,
    deleted: bool,
) -> Value {
    if deleted {
        return json!({
            "id": "deleted",
            "name": "삭제됨",
            "avatar": null,
            "badge": "member",
        });
    }
    let prof = profiles.get(user_id);
    let starter_prof = starter_publisher_profile(user_id);
    let name: String = prof
        .and_then(|p| p.name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            starter_prof
                .map(|p| p.name.trim())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or("창작자")
        .chars()
        .take(80)
        .collect();
    let avatar = prof
        .and_then(|p| p.avatar.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            starter_prof
                .and_then(|p| p.avatar.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(|s| json!(s.chars().take(2048).collect::<String>()))
        .unwrap_or(Value::Null);
    json!({
        "id": user_id,
        "name": name,
        "avatar": avatar,
        "badge": author_badge(user_id, resource, evidence),
    })
}

#[allow(clippy::too_many_arguments)]
pub fn project_review_json(
    rev: &MarketReviewRecord,
    resource_id: &str,
    resource: &ResourceReleaseRecord,
    profiles: &Profiles,
    evidence: &HashMap<String, MembershipEvidence>,
    ledger: &CreatorMarketplaceLedger,
    viewer_id: Option<&str>,
    rep: SocialRepresentation,
    verified_purchasers: &HashSet<String>,
    attachments: Option<&Vec<Value>>,
) -> Value {
    let helpful_users = ledger.review_helpful.get(&rev.id);
    let helpful_count = helpful_users.map_or(0, Vec::len);
    let helpful_by_viewer = viewer_id
        .is_some_and(|vid| helpful_users.is_some_and(|list| list.iter().any(|u| u == vid)));
    let is_mine = viewer_id.is_some_and(|vid| vid == rev.user_id);
    let mut obj = json!({
        "id": rev.id,
        "resourceId": resource_id,
        "author": project_author(&rev.user_id, profiles, resource, evidence, false),
        "rating": rev.rating,
        "title": rev.title,
        "content": rev.content,
        "roleTag": rev.role_tag,
        "tags": rev.tags,
        "qualification": rev.qualification,
        "sourceResourceVersion": rev.source_resource_version,
        "installedResourceVersion": rev.installed_resource_version,
        "helpfulCount": helpful_count,
        "helpfulByViewer": helpful_by_viewer,
        "isMine": is_mine,
        "canDelete": is_mine,
        "createdAt": format_iso8601_utc(rev.created_at_ms),
    });
    if let Value::Object(ref mut map) = obj {
        if rep.include_purchase_verification {
            map.insert(
                "verifiedPurchase".into(),
                json!(verified_purchasers.contains(&rev.user_id)),
            );
        }
        if let Some(att_list) = attachments {
            map.insert("attachments".into(), json!(att_list));
        }
        if rep.include_review_curation {
            let cur = ledger.review_curations.get(&rev.id);
            map.insert(
                "curation".into(),
                json!({
                    "placement": cur.map_or("normal", |c| c.placement.as_str()),
                    "revision": cur.map_or(0, |c| c.revision),
                }),
            );
        }
    }
    obj
}

pub fn build_social_page_json(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    resource_id: &str,
    viewer_id: Option<&str>,
    viewer_is_staff: bool,
    rep: SocialRepresentation,
) -> Result<Value, ApiError> {
    let pub_profiles =
        state.domain_profiles(publisher_ids_for_resource(ledger, resource_id), false)?;
    let resource = find_public_visible_resource(ledger, &pub_profiles, resource_id)
        .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
    let tid = package_thread_id(&resource.publisher_id, &resource.package_id);

    let total_comment_count = ledger.comments.values().filter(|c| c.thread_id == tid).count();
    let mut roots: Vec<&MarketCommentRecord> = ledger
        .comments
        .values()
        .filter(|c| c.thread_id == tid && c.parent_id.is_none())
        .collect();
    roots.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.id.cmp(&a.id))
    });
    let roots_truncated = roots.len() > COMMENT_PAGE_SIZE;
    let root_page: Vec<&MarketCommentRecord> = roots.into_iter().take(COMMENT_PAGE_SIZE).collect();
    let root_ids: HashSet<&str> = root_page.iter().map(|c| c.id.as_str()).collect();

    let reply_limit = COMMENT_PAGE_SIZE * 5;
    let mut replies: Vec<&MarketCommentRecord> = ledger
        .comments
        .values()
        .filter(|c| {
            c.thread_id == tid
                && c.parent_id
                    .as_deref()
                    .is_some_and(|pid| root_ids.contains(pid))
        })
        .collect();
    replies.sort_by(|a, b| {
        a.created_at_ms
            .cmp(&b.created_at_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    let replies_truncated = replies.len() > reply_limit;
    let reply_page: Vec<&MarketCommentRecord> = replies.into_iter().take(reply_limit).collect();

    let mut all_comments: Vec<&MarketCommentRecord> =
        Vec::with_capacity(root_page.len() + reply_page.len());
    all_comments.extend(root_page);
    all_comments.extend(reply_page);

    let mut all_reviews: Vec<&MarketReviewRecord> = ledger
        .reviews
        .values()
        .filter(|r| r.thread_id == tid && !r.hidden)
        .collect();
    let total_reviews = all_reviews.len();
    let mut dist = [0usize; 5];
    let mut rating_sum = 0u64;
    let mut recommended = 0usize;
    for r in &all_reviews {
        rating_sum += u64::from(r.rating);
        if r.rating >= 4 {
            recommended += 1;
        }
        if (1..=5).contains(&r.rating) {
            dist[(r.rating - 1) as usize] += 1;
        }
    }
    let average = if total_reviews > 0 {
        rating_sum as f64 / total_reviews as f64
    } else {
        0.0
    };
    let recommend_pct = if total_reviews > 0 {
        ((recommended as f64 / total_reviews as f64) * 100.0).round() as usize
    } else {
        0
    };

    all_reviews.sort_by(|a, b| {
        let cur_ord = if rep.include_review_curation {
            let pa = ledger
                .review_curations
                .get(&a.id)
                .map_or(1, |c| placement_priority(&c.placement));
            let pb = ledger
                .review_curations
                .get(&b.id)
                .map_or(1, |c| placement_priority(&c.placement));
            pa.cmp(&pb)
        } else {
            std::cmp::Ordering::Equal
        };
        cur_ord
            .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
            .then_with(|| b.id.cmp(&a.id))
    });
    let reviews_truncated = all_reviews.len() > REVIEW_PAGE_SIZE;
    let mut review_page: Vec<&MarketReviewRecord> =
        all_reviews.iter().copied().take(REVIEW_PAGE_SIZE).collect();
    let my_review = viewer_id.and_then(|vid| all_reviews.iter().copied().find(|r| r.user_id == vid));
    if let Some(mine) = my_review {
        if !review_page.iter().any(|r| r.id == mine.id) {
            review_page.push(mine);
        }
    }

    let mut author_ids: HashSet<String> = HashSet::new();
    for c in &all_comments {
        author_ids.insert(c.user_id.clone());
    }
    for r in &review_page {
        author_ids.insert(r.user_id.clone());
    }
    if let Some(vid) = viewer_id {
        author_ids.insert(vid.to_string());
    }
    let profiles = state.domain_profiles(author_ids.iter().map(String::as_str), false)?;
    let evidence = collect_membership_evidence(ledger, resource, &author_ids);

    let reviewer_ids: Vec<String> = review_page.iter().map(|r| r.user_id.clone()).collect();
    let verified_purchasers = if rep.include_purchase_verification {
        load_verified_purchasers(
            state,
            &resource.publisher_id,
            &resource.package_id,
            resource_id,
            &reviewer_ids,
        )
    } else {
        HashSet::new()
    };

    let photos_enabled = runtime.photos_enabled();
    let photo_map = if rep.include_review_photos && photos_enabled {
        let rids: Vec<&str> = review_page.iter().map(|r| r.id.as_str()).collect();
        Some(public_attachments_for_reviews(ledger, &tid, resource_id, &rids))
    } else {
        None
    };

    let comments_json: Vec<Value> = all_comments
        .iter()
        .map(|c| {
            let deleted = c.deleted_at_ms.is_some();
            let likes = ledger.comment_likes.get(&c.id);
            json!({
                "id": c.id,
                "resourceId": resource_id,
                "parentId": c.parent_id,
                "depth": usize::from(c.parent_id.is_some()),
                "author": project_author(&c.user_id, &profiles, resource, &evidence, deleted),
                "content": if deleted { "" } else { c.content.as_str() },
                "deleted": deleted,
                "likeCount": if deleted { 0 } else { likes.map_or(0, Vec::len) },
                "likedByViewer": !deleted && viewer_id.is_some_and(|vid| likes.is_some_and(|list| list.iter().any(|u| u == vid))),
                "canDelete": !deleted && viewer_id.is_some_and(|vid| vid == c.user_id || viewer_is_staff),
                "createdAt": format_iso8601_utc(c.created_at_ms),
            })
        })
        .collect();

    let empty_vec = Vec::new();
    let reviews_json: Vec<Value> = review_page
        .iter()
        .map(|r| {
            let att_ref = photo_map
                .as_ref()
                .map(|m| m.get(&r.id).unwrap_or(&empty_vec));
            project_review_json(
                r,
                resource_id,
                resource,
                &profiles,
                &evidence,
                ledger,
                viewer_id,
                rep,
                &verified_purchasers,
                att_ref,
            )
        })
        .collect();

    let viewer_ev = viewer_id.and_then(|vid| evidence.get(vid));
    let verif_supported = studio_confirmable_kind(&resource.kind);
    let review_requirement = if viewer_id.is_none() {
        "login"
    } else if viewer_id == Some(resource.publisher_id.as_str()) {
        "publisher-cannot-review"
    } else if viewer_ev.is_none() {
        "add-to-library"
    } else if verif_supported && !viewer_ev.is_some_and(|e| e.studio_install_verified) {
        "open-in-studio"
    } else {
        "none"
    };
    let review_qualification = if review_requirement != "none" {
        "none"
    } else if viewer_ev.is_some_and(|e| e.studio_install_verified) {
        "studio"
    } else {
        "library"
    };

    let mut viewer_obj = json!({
        "authenticated": viewer_id.is_some(),
        "libraryMembership": viewer_ev.map_or("none", |e| e.membership),
        "studioVerificationSupported": verif_supported,
        "studioInstallVerified": viewer_ev.is_some_and(|e| e.studio_install_verified),
        "canComment": viewer_id.is_some(),
        "canReview": review_requirement == "none",
        "reviewQualification": review_qualification,
        "reviewRequirement": review_requirement,
        "myReviewId": my_review.map(|r| r.id.as_str()),
    });
    if rep.include_review_curation {
        if let Value::Object(ref mut m) = viewer_obj {
            m.insert("canCurateReviews".into(), json!(viewer_is_staff));
        }
    }

    let mut page = json!({
        "resourceId": resource_id,
        "publisherId": resource.publisher_id,
        "packageId": resource.package_id,
        "resourceVersion": resource.resource_version,
        "comments": comments_json,
        "reviews": reviews_json,
        "stats": {
            "average": average,
            "totalCount": total_reviews,
            "recommendPercentage": recommend_pct,
            "distribution": {
                "1": dist[0],
                "2": dist[1],
                "3": dist[2],
                "4": dist[3],
                "5": dist[4],
            },
        },
        "viewer": viewer_obj,
        "totalCommentCount": total_comment_count,
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        "truncated": {
            "comments": roots_truncated || replies_truncated || total_comment_count > all_comments.len(),
            "reviews": reviews_truncated,
        },
    });
    if rep.include_review_photos {
        if let Value::Object(ref mut m) = page {
            m.insert("reviewPhotos".into(), json!({ "enabled": photos_enabled }));
        }
    }
    Ok(page)
}
