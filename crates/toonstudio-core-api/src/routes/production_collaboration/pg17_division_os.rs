#![forbid(unsafe_code)]
//! PG17 직접 연동: 산업형 분업 OS — 분할·합본·바이너리 잠금·회차 슬라이스 조회 (5개 라우트).

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::division_os::{
    self as pg_div,
    locks_and_qa::{self as pg_lqa, AcquireBinaryLockInput, ReleaseBinaryLockInput},
    DivisionActorAccess, SavePartitionedSlicesInput, SliceDraft,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::division_os::{
    build_plans, check, coverage_complete, cut_range, decorate_slice, is_done,
    reject_unknown_query, valid_asset_key, AcquireLockDto, BuiltPlans, MasterDigest,
    MasterSliceDigest, PartitionDto, StitchDto, STAGE_CODES,
};
use super::ledger::now_ms;
use super::pg17::{
    map_pg_rw_err, parse_strict_json_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool,
};
use super::pg17_division_os_qa::{get_pipeline_matrix, get_royalty_ledger, inspect_slice_qa};

fn raw_locks_tail(raw_path: &str) -> Option<&str> {
    let clean = raw_path.split('?').next().unwrap_or(raw_path);
    let mut cursor = clean;
    for kw in ["api", "production", "locks"] {
        cursor = cursor.trim_start_matches('/');
        let (seg, rest) = cursor.split_once('/')?;
        if !seg.eq_ignore_ascii_case(kw) {
            return None;
        }
        cursor = rest;
    }
    Some(cursor)
}

pub(super) fn to_i32_pg(val: i64, msg: &str) -> Result<i32, ApiError> {
    i32::try_from(val).map_err(|_| private_no_store_err(ApiError::bad_request(msg)))
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method == HttpMethod::Delete && segs.len() >= 2 && segs[0].eq_ignore_ascii_case("locks")
    {
        if let Some(tail) = raw_locks_tail(&req.path) {
            check(
                !tail.contains("//") && !tail.contains(".."),
                "소재 키에 경로 탐색 문자열을 포함할 수 없어요.",
            )
            .map_err(private_no_store_err)?;
        }
        return release_binary_lock(state, req, ctx, &segs[1..].join("/")).map(Some);
    }
    match (&req.method, segs) {
        (HttpMethod::Post, [ep_kw, eid, sl_kw, pt_kw])
            if ep_kw.eq_ignore_ascii_case("episodes")
                && sl_kw.eq_ignore_ascii_case("slices")
                && pt_kw.eq_ignore_ascii_case("partition") =>
        {
            partition_slices(state, req, ctx, eid).map(Some)
        }
        (HttpMethod::Post, [sl_kw, sid, st_kw])
            if sl_kw.eq_ignore_ascii_case("slices") && st_kw.eq_ignore_ascii_case("stitch") =>
        {
            stitch_slice(state, req, ctx, sid).map(Some)
        }
        (HttpMethod::Post, [lk_kw, acq_kw])
            if lk_kw.eq_ignore_ascii_case("locks") && acq_kw.eq_ignore_ascii_case("acquire") =>
        {
            acquire_binary_lock(state, req, ctx).map(Some)
        }
        (HttpMethod::Post, [sl_kw, sid, qa_kw])
            if sl_kw.eq_ignore_ascii_case("slices") && qa_kw.eq_ignore_ascii_case("qa-inspect") =>
        {
            inspect_slice_qa(state, req, ctx, sid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pr_kw, pid, ep_kw, eid, sl_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && ep_kw.eq_ignore_ascii_case("episodes")
                && sl_kw.eq_ignore_ascii_case("slices") =>
        {
            list_episode_slices(state, req, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pr_kw, pid, pm_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && pm_kw.eq_ignore_ascii_case("pipeline-matrix") =>
        {
            get_pipeline_matrix(state, req, ctx, pid).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [pr_kw, pid, rl_kw])
            if pr_kw.eq_ignore_ascii_case("projects")
                && rl_kw.eq_ignore_ascii_case("royalty-ledger") =>
        {
            get_royalty_ledger(state, req, ctx, pid).map(Some)
        }
        _ => Ok(None),
    }
}

fn partition_slices(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let ep_id = require_id_pg(raw_eid, "episodeId")?;
    let dto: PartitionDto = parse_strict_json_pg(req, "분할 요청 본문이 올바르지 않아요.")?;
    let now = now_ms();
    let now_iso = format_iso8601_utc(now);
    let BuiltPlans {
        project_id: pid,
        stage_code: stage,
        preset,
        replace_existing: replace,
        total_cuts,
        plans,
    } = build_plans(&ep_id, dto, now).map_err(private_no_store_err)?;

    let access =
        pg_div::resolve_actor_access(pool, &actor_id, &pid).map_err(map_pg_rw_err)?;
    if !access.is_pd && !access.is_ad {
        return Err(private_no_store_err(ApiError::forbidden(
            "컷 슬라이스 분할은 PD 또는 AD 권한이 필요해요.",
        )));
    }
    let existing =
        pg_div::list_slices_by_stage(pool, &pid, &ep_id, &stage).map_err(map_pg_rw_err)?;
    let preserved: Vec<Value> = existing
        .into_iter()
        .filter(|s| !replace || is_done(s))
        .collect();
    let mut drafts = Vec::with_capacity(plans.len());
    for (id, cs, ce, folders, assignee, lease_exp, due_at) in plans {
        drafts.push(SliceDraft {
            id,
            cut_start: to_i32_pg(cs, "컷 범위가 올바르지 않아요.")?,
            cut_end: to_i32_pg(ce, "컷 범위가 올바르지 않아요.")?,
            allowed_folders: folders,
            assignee_user_id: assignee,
            lease_expires_at_iso: Some(lease_exp),
            due_at_iso: due_at,
        });
    }
    let overlaps = pg_div::detect_cut_overlaps(&drafts, &preserved);
    if !overlaps.is_empty() {
        return Err(private_no_store_err(ApiError::conflict(
            "cut_slice_overlap",
            "요청한 컷 범위가 기존 또는 다른 슬라이스와 겹쳐요.",
            Some(json!({ "overlaps": overlaps })),
        )));
    }
    let mut saved = pg_div::save_partitioned_slices(
        pool,
        SavePartitionedSlicesInput {
            actor_user_id: actor_id,
            project_id: pid.clone(),
            episode_id: ep_id.clone(),
            stage_code: stage.clone(),
            replace_existing: replace,
            slices: drafts,
            now_iso,
        },
    )
    .map_err(map_pg_rw_err)?;
    saved.sort_by_key(|v| cut_range(v).0);
    let stage_slices =
        pg_div::list_slices_by_stage(pool, &pid, &ep_id, &stage).map_err(map_pg_rw_err)?;
    let eff_total = stage_slices
        .iter()
        .map(|s| cut_range(s).1)
        .fold(total_cuts, i64::max);
    Ok(private_no_store_json(
        201,
        &json!({
            "projectId": pid,
            "episodeId": ep_id,
            "stageCode": stage,
            "preset": preset,
            "totalCuts": eff_total,
            "coverageComplete": coverage_complete(&stage_slices, eff_total),
            "slices": saved.iter().map(|s| decorate_slice(s, eff_total)).collect::<Vec<_>>(),
        }),
    ))
}

fn stitch_slice(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let slice_id = require_id_pg(raw_sid, "sliceId")?;
    // 본문 파싱 전에 슬라이스 존재 및 PD/AD 권한을 선확인한다.
    let anchor = pg_div::get_slice_by_id(pool, &slice_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| {
            private_no_store_err(ApiError::not_found("합본 대상 컷 슬라이스를 찾을 수 없어요."))
        })?;
    let anchor_pid = anchor["projectId"].as_str().unwrap_or("");
    let anchor_eid = anchor["episodeId"].as_str().unwrap_or("");
    let anchor_stage = anchor["stageCode"].as_str().unwrap_or("");
    let access =
        pg_div::resolve_actor_access(pool, &actor_id, anchor_pid).map_err(map_pg_rw_err)?;
    if !access.is_pd && !access.is_ad {
        return Err(private_no_store_err(ApiError::forbidden(
            "마스터 원고 합본은 PD 또는 AD 권한이 필요해요.",
        )));
    }

    let dto: StitchDto = parse_strict_json_pg(req, "합본 요청 본문이 올바르지 않아요.")?;
    let filter_pid = dto
        .project_id
        .as_deref()
        .map(|p| require_id_pg(p, "projectId"))
        .transpose()?;
    if filter_pid.as_deref().is_some_and(|p| p != anchor_pid) {
        return Err(private_no_store_err(ApiError::not_found(
            "해당 프로젝트에서 컷 슬라이스를 찾을 수 없어요.",
        )));
    }
    check(
        dto.expected_total_cuts.is_none_or(|n| (1..=10_000).contains(&n)),
        "expectedTotalCuts 범위가 올바르지 않아요.",
    )
    .map_err(private_no_store_err)?;
    let ids_opt = dto
        .slice_ids
        .map(|list| {
            check(!list.is_empty() && list.len() <= 200, "sliceIds 배열이 올바르지 않아요.")?;
            let mut u = Vec::new();
            for s in list {
                let id = require_id_pg(&s, "sliceId")?;
                if !u.contains(&id) {
                    u.push(id);
                }
            }
            Ok::<_, ApiError>(u)
        })
        .transpose()
        .map_err(private_no_store_err)?;

    let mut targets: Vec<Value> = if let Some(ref ids) = ids_opt {
        check(
            ids.contains(&slice_id),
            "요청 경로의 sliceId가 sliceIds 목록에 포함되어야 해요.",
        )
        .map_err(private_no_store_err)?;
        let rows = pg_div::list_slices_by_ids(pool, ids).map_err(map_pg_rw_err)?;
        if rows.len() != ids.len() {
            return Err(private_no_store_err(ApiError::not_found(
                "지정한 슬라이스 중 존재하지 않는 항목이 있어요.",
            )));
        }
        for rec in &rows {
            check(
                rec["projectId"].as_str() == Some(anchor_pid)
                    && rec["episodeId"].as_str() == Some(anchor_eid)
                    && rec["stageCode"].as_str() == Some(anchor_stage),
                "같은 프로젝트·회차·공정의 슬라이스만 함께 합본할 수 있어요.",
            )
            .map_err(private_no_store_err)?;
        }
        rows
    } else if dto.stitch_whole_stage {
        pg_div::list_slices_by_stage(pool, anchor_pid, anchor_eid, anchor_stage)
            .map_err(map_pg_rw_err)?
    } else {
        vec![anchor.clone()]
    };
    targets.sort_by_key(cut_range);

    let unapproved: Vec<String> = targets
        .iter()
        .filter(|s| !is_done(s))
        .filter_map(|s| s["id"].as_str().map(str::to_string))
        .collect();
    let missing_rev: Vec<String> = targets
        .iter()
        .filter(|s| s["latestRevHash"].as_str().map(str::trim).unwrap_or("").is_empty())
        .filter_map(|s| s["id"].as_str().map(str::to_string))
        .collect();
    let (mut overlapping, mut missing_ranges) = (Vec::new(), Vec::new());
    if !targets.is_empty() {
        if dto.expected_total_cuts.is_some() && cut_range(&targets[0]).0 > 1 {
            missing_ranges.push(json!({ "start": 1, "end": cut_range(&targets[0]).0 - 1 }));
        }
        for w in targets.windows(2) {
            let ((_, pe), (cs, _)) = (cut_range(&w[0]), cut_range(&w[1]));
            if cs <= pe {
                overlapping.push(json!({ "firstId": w[0]["id"], "secondId": w[1]["id"] }));
            } else if cs > pe + 1 {
                missing_ranges.push(json!({ "start": pe + 1, "end": cs - 1 }));
            }
        }
        if let Some(exp) = dto.expected_total_cuts {
            let last_e = cut_range(&targets[targets.len() - 1]).1;
            if last_e < exp {
                missing_ranges.push(json!({ "start": last_e + 1, "end": exp }));
            }
        }
    }
    if targets.is_empty()
        || !unapproved.is_empty()
        || !missing_rev.is_empty()
        || !overlapping.is_empty()
        || !missing_ranges.is_empty()
    {
        return Err(private_no_store_err(ApiError::conflict(
            "slice_stitch_precondition_failed",
            "미승인·리비전 누락·컷 누락 또는 겹침이 있어 마스터 원고를 합본할 수 없어요.",
            Some(json!({
                "unapprovedSliceIds": unapproved,
                "missingRevisionSliceIds": missing_rev,
                "missingCutRanges": missing_ranges,
                "overlappingSlices": overlapping,
            })),
        )));
    }

    let already = targets.iter().all(|s| s["status"].as_str() == Some("stitched"));
    let digest = MasterDigest {
        project_id: anchor_pid.to_string(),
        episode_id: anchor_eid.to_string(),
        stage_code: anchor_stage.to_string(),
        slices: targets
            .iter()
            .map(|s| {
                let (cs, ce) = cut_range(s);
                let mut f: Vec<String> = s["allowedFolders"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect();
                f.sort();
                MasterSliceDigest {
                    id: s["id"].as_str().unwrap_or("").to_string(),
                    cut_start: cs,
                    cut_end: ce,
                    latest_rev_hash: s["latestRevHash"].as_str().map(str::to_string),
                    allowed_folders: f,
                }
            })
            .collect(),
    };
    let hash = format!(
        "sha256:{}",
        sha256_hex(serde_json::to_string(&digest).unwrap_or_default().as_bytes())
    );
    let now_iso = format_iso8601_utc(now_ms());
    let target_ids: Vec<String> = targets
        .iter()
        .filter_map(|s| s["id"].as_str().map(str::to_string))
        .collect();
    if !already {
        let _ = pg_div::mark_slices_stitched(
            pool,
            &actor_id,
            anchor_pid,
            anchor_eid,
            anchor_stage,
            &target_ids,
            &now_iso,
        )
        .map_err(map_pg_rw_err)?;
    }
    let total_cuts: i64 = targets
        .iter()
        .map(|s| {
            let (cs, ce) = cut_range(s);
            ce - cs + 1
        })
        .sum();
    Ok(private_no_store_json(
        201,
        &json!({
            "projectId": anchor_pid,
            "episodeId": anchor_eid,
            "stageCode": anchor_stage,
            "masterManuscriptHash": hash,
            "totalCuts": total_cuts,
            "cutRange": {
                "start": cut_range(&targets[0]).0,
                "end": cut_range(&targets[targets.len() - 1]).1,
            },
            "stitchedSliceIds": target_ids,
            "alreadyStitched": already,
            "stitchedAt": now_iso,
            "manifest": targets.iter().map(|s| {
                let (cs, ce) = cut_range(s);
                json!({
                    "sliceId": s["id"],
                    "cutStart": cs,
                    "cutEnd": ce,
                    "latestRevHash": s["latestRevHash"],
                    "allowedFolders": s["allowedFolders"],
                })
            }).collect::<Vec<_>>(),
        }),
    ))
}

fn acquire_binary_lock(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let dto: AcquireLockDto = parse_strict_json_pg(req, "잠금 요청 본문이 올바르지 않아요.")?;
    let pid = require_id_pg(&dto.project_id, "projectId")?;
    let asset_key = valid_asset_key(&dto.asset_key).map_err(private_no_store_err)?;
    let reason = dto.lock_reason.trim().to_string();
    check(
        !reason.is_empty() && reason.chars().count() <= 500 && (5..=1_440).contains(&dto.ttl_minutes),
        "잠금 사유 또는 TTL이 올바르지 않아요.",
    )
    .map_err(private_no_store_err)?;
    let access =
        pg_div::resolve_actor_access(pool, &actor_id, &pid).map_err(map_pg_rw_err)?;
    if !access.edit {
        return Err(private_no_store_err(ApiError::forbidden(
            "바이너리 소재 체크아웃은 편집 권한이 필요해요.",
        )));
    }
    if dto.force_takeover && !access.is_pd {
        return Err(private_no_store_err(ApiError::forbidden(
            "활성 잠금 강제 회수는 PD 권한이 필요해요.",
        )));
    }
    let fmt = asset_key
        .rsplit_once('.')
        .filter(|(_, e)| !e.is_empty())
        .map_or_else(|| "binary".into(), |(_, e)| e.to_ascii_lowercase());
    let mut out = pg_lqa::acquire_binary_lock(
        pool,
        AcquireBinaryLockInput {
            project_id: pid,
            asset_key,
            holder_user_id: actor_id,
            lock_reason: reason,
            ttl_minutes: dto.ttl_minutes,
            force_takeover: dto.force_takeover,
            now_ms: now_ms(),
        },
    )
    .map_err(map_pg_rw_err)?;
    if let Value::Object(ref mut m) = out {
        m.insert("assetFormat".into(), json!(fmt));
    }
    Ok(private_no_store_json(201, &out))
}

fn release_binary_lock(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_key: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let asset_key = valid_asset_key(raw_key).map_err(private_no_store_err)?;
    reject_unknown_query(req, &["projectId", "force"]).map_err(private_no_store_err)?;
    let filter_pid = req
        .query_first("projectId")
        .map(|v| require_id_pg(v, "projectId"))
        .transpose()?;
    let force_opt = match req.query_first("force") {
        None => None,
        Some("true") => Some(true),
        Some("false") => Some(false),
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "force 쿼리는 true 또는 false여야 해요.",
            )))
        }
    };
    let ex = pg_lqa::get_binary_lock(pool, &asset_key)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| {
            private_no_store_err(ApiError::not_found("해당 소재의 활성 잠금을 찾을 수 없어요."))
        })?;
    let ex_pid = ex["projectId"].as_str().unwrap_or("");
    if filter_pid.as_deref().is_some_and(|p| p != ex_pid) {
        return Err(private_no_store_err(ApiError::not_found(
            "해당 프로젝트에서 소재 잠금을 찾을 수 없어요.",
        )));
    }
    let _access: DivisionActorAccess =
        pg_div::resolve_actor_access(pool, &actor_id, ex_pid).map_err(map_pg_rw_err)?;
    let now = now_ms();
    let released = pg_lqa::release_binary_lock(
        pool,
        ReleaseBinaryLockInput {
            actor_user_id: actor_id,
            project_id: ex_pid.to_string(),
            asset_key,
            force_opt,
            now_ms: now,
        },
    )
    .map_err(map_pg_rw_err)?
    .ok_or_else(|| {
        private_no_store_err(ApiError::not_found("해당 소재의 활성 잠금을 찾을 수 없어요."))
    })?;
    Ok(private_no_store_json(200, &released))
}

fn list_episode_slices(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let episode_id = require_id_pg(raw_eid, "episodeId")?;
    reject_unknown_query(req, &["stageCode"]).map_err(private_no_store_err)?;
    let stage_filter = match req.query_first("stageCode") {
        None => None,
        Some(v) if STAGE_CODES.contains(&v) => Some(v),
        Some(_) => {
            return Err(private_no_store_err(ApiError::bad_request(
                "stageCode 값이 올바르지 않아요.",
            )))
        }
    };
    let _ = pg_div::resolve_actor_access(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    let slices = match stage_filter {
        Some(stage) => pg_div::list_slices_by_stage(pool, &project_id, &episode_id, stage)
            .map_err(map_pg_rw_err)?,
        None => pg_div::list_project_slices(pool, &project_id)
            .map_err(map_pg_rw_err)?
            .into_iter()
            .filter(|slice| slice["episodeId"].as_str() == Some(episode_id.as_str()))
            .collect(),
    };
    Ok(private_no_store_json(
        200,
        &json!({
            "projectId": project_id,
            "episodeId": episode_id,
            "slices": slices,
        }),
    ))
}

