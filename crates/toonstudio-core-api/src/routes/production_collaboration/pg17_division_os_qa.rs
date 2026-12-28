#![forbid(unsafe_code)]
//! PG17 직접 연동: 산업형 분업 OS — AD QA 검수·공정 매트릭스·정산 원장 (3개 라우트).

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::division_os::{
    self as pg_div,
    locks_and_qa::{
        self as pg_lqa, QaLedgerAccrualInput, RecordQaInspectionInput, RoyaltyLedgerFilter,
    },
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::division_os::{
    check, cut_range, is_done, natural_cmp, parse_q_i64, reject_unknown_query,
    stage_default_role, studio_no9_terms, valid_rev_hash, QaInspectDto, QA_VERDICTS, ROLE_CODES,
    SETTLEMENT_MODELS, STAGE_CODES,
};
use super::ledger::now_ms;
use super::pg17::{
    map_pg_rw_err, parse_strict_json_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool,
};
use super::pg17_division_os::to_i32_pg;

pub(super) fn inspect_slice_qa(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let slice_id = require_id_pg(raw_sid, "sliceId")?;
    // 본문 파싱 전에 슬라이스 존재 및 AD/PD 권한을 선확인한다.
    let slice_rec = pg_div::get_slice_by_id(pool, &slice_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| {
            private_no_store_err(ApiError::not_found("검수 대상 컷 슬라이스를 찾을 수 없어요."))
        })?;
    let slice_pid = slice_rec["projectId"].as_str().unwrap_or("");
    let slice_eid = slice_rec["episodeId"].as_str().unwrap_or("");
    let slice_stage = slice_rec["stageCode"].as_str().unwrap_or("");
    let access =
        pg_div::resolve_actor_access(pool, &actor_id, slice_pid).map_err(map_pg_rw_err)?;
    if !access.is_ad && !access.is_pd {
        return Err(private_no_store_err(ApiError::forbidden(
            "AD 5종 자동 검수 저장은 AD 또는 PD 권한이 필요해요.",
        )));
    }

    let dto: QaInspectDto = parse_strict_json_pg(req, "QA 검수 요청 본문이 올바르지 않아요.")?;
    let filter_pid = dto
        .project_id
        .as_deref()
        .map(|p| require_id_pg(p, "projectId"))
        .transpose()?;
    if filter_pid.as_deref().is_some_and(|p| p != slice_pid) {
        return Err(private_no_store_err(ApiError::not_found(
            "해당 프로젝트에서 컷 슬라이스를 찾을 수 없어요.",
        )));
    }
    let rev_hash = valid_rev_hash(&dto.revision_hash).map_err(private_no_store_err)?;
    let payee_opt = dto
        .payee_user_id
        .as_deref()
        .map(|p| require_id_pg(p, "payeeUserId"))
        .transpose()?;
    check(
        dto.palette_drift_max.is_finite()
            && (0.0..=200.0).contains(&dto.palette_drift_max)
            && dto.line_width_cv.is_finite()
            && (0.0..=10.0).contains(&dto.line_width_cv)
            && dto.colorscript_mood_drift.is_finite()
            && (0.0..=10.0).contains(&dto.colorscript_mood_drift)
            && dto.redline_strokes.len() <= 500
            && dto.verdict.as_deref().is_none_or(|v| QA_VERDICTS.contains(&v))
            && dto.role_code.as_deref().is_none_or(|r| ROLE_CODES.contains(&r))
            && dto
                .settlement_model
                .as_deref()
                .is_none_or(|m| SETTLEMENT_MODELS.contains(&m))
            && dto.per_cut_rate_krw.is_none_or(|n| (0..=10_000_000).contains(&n))
            && dto.royalty_bps.is_none_or(|n| (0..=10_000).contains(&n))
            && dto.mg_advance_krw.is_none_or(|n| (0..=1_000_000_000_000).contains(&n))
            && dto.flat_amount_krw.is_none_or(|n| (0..=1_000_000_000_000).contains(&n)),
        "QA 검수 입력 범위를 확인해 주세요.",
    )
    .map_err(private_no_store_err)?;
    let mut strokes_val = serde_json::to_value(&dto.redline_strokes)
        .map_err(|_| private_no_store_err(ApiError::bad_request("레드라인 스트로크 형식이 올바르지 않아요.")))?;
    if let Some(arr) = strokes_val.as_array_mut() {
        for st in arr.iter_mut() {
            let sid = st["id"].as_str().unwrap_or("");
            let norm_id = require_id_pg(sid, "stroke.id")?;
            let cut_no = st["cutNumber"].as_i64().unwrap_or(0);
            let pts = st["points"].as_array();
            let pts_ok = pts.is_some_and(|p| {
                !p.is_empty()
                    && p.len() <= 2_000
                    && p.iter().all(|pt| {
                        pt["x"].as_f64().is_some_and(|v| v.is_finite() && (0.0..=100_000.0).contains(&v))
                            && pt["y"].as_f64().is_some_and(|v| v.is_finite() && (0.0..=100_000.0).contains(&v))
                    })
            });
            check(
                (1..=10_000).contains(&cut_no)
                    && pts_ok
                    && st.get("color").and_then(Value::as_str).is_none_or(|c| !c.trim().is_empty() && c.trim().chars().count() <= 64)
                    && st.get("width").and_then(Value::as_f64).is_none_or(|w| w.is_finite() && (0.5..=120.0).contains(&w))
                    && st.get("note").and_then(Value::as_str).is_none_or(|n| n.trim().chars().count() <= 1_000)
                    && st.get("voicePinUrl").and_then(Value::as_str).is_none_or(|u| u.trim().len() <= 2_048 && u.trim().starts_with("https://")),
                "레드라인 스트로크 형식이 올바르지 않아요.",
            )
            .map_err(private_no_store_err)?;
            if let Some(obj) = st.as_object_mut() {
                obj.insert("id".into(), json!(norm_id));
            }
        }
    }

    let (pal_ok, line_ok, mood_ok) = (
        dto.palette_drift_max <= 3.5,
        dto.line_width_cv <= 0.18,
        dto.colorscript_mood_drift <= 0.25,
    );
    let failed: Vec<&str> = [
        (pal_ok, "palette_drift_exceeded"),
        (line_ok, "line_width_cv_exceeded"),
        (mood_ok, "colorscript_mood_drift_exceeded"),
        (dto.mobile375_ok, "mobile_375_readability_failed"),
        (dto.rights_bom_ok, "rights_bom_blocked"),
    ]
    .into_iter()
    .filter(|(ok, _)| !*ok)
    .map(|(_, code)| code)
    .collect();
    let recommended = if !dto.rights_bom_ok {
        "rejected"
    } else if failed.len() >= 2 || !dto.mobile375_ok {
        "retake"
    } else if failed.len() == 1 {
        "conditional"
    } else {
        "approved"
    };
    let verdict = dto.verdict.unwrap_or_else(|| recommended.into());
    if verdict == "approved" && !dto.rights_bom_ok {
        return Err(private_no_store_err(ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "rights_bom_approval_blocked",
                "message": "Rights BOM 미통과 슬라이스는 승인할 수 없어요.",
                "failedChecks": failed,
            }),
        )));
    }

    let (cs, ce) = cut_range(&slice_rec);
    let cuts = ce - cs + 1;
    let payee = payee_opt.or_else(|| slice_rec["assigneeUserId"].as_str().map(str::to_string));
    let (accrual, cuts_added, amt_added) = if let Some(payee_id) = payee {
        let role = dto
            .role_code
            .unwrap_or_else(|| stage_default_role(slice_stage).into());
        let model = dto
            .settlement_model
            .unwrap_or_else(|| "hybrid-base-plus-royalty".into());
        let (def_rate, def_bps) = studio_no9_terms(&role);
        let rate = dto.per_cut_rate_krw.unwrap_or(def_rate);
        let bps = dto.royalty_bps.unwrap_or(if matches!(model.as_str(), "per-cut" | "flat") {
            0
        } else {
            def_bps
        });
        let base_add = if model == "flat" {
            dto.flat_amount_krw.unwrap_or(cuts * rate)
        } else {
            cuts * rate
        };
        let mg_add = if model == "mg-recoup-rs" {
            dto.mg_advance_krw.unwrap_or(0)
        } else {
            0
        };
        (
            Some(QaLedgerAccrualInput {
                ledger_id: format!("ledger:{slice_pid}:{slice_eid}:{payee_id}:{role}"),
                project_id: slice_pid.to_string(),
                episode_id: slice_eid.to_string(),
                payee_user_id: payee_id,
                role_code: role,
                settlement_model: model,
                cuts_added: to_i32_pg(cuts, "컷 수 범위가 올바르지 않아요.")?,
                base_amount_added_krw: base_add,
                flat_amount_krw: dto.flat_amount_krw,
                royalty_bps: to_i32_pg(bps, "로열티 bps 범위가 올바르지 않아요.")?,
                mg_advance_krw: mg_add,
            }),
            cuts,
            base_add,
        )
    } else {
        (None, 0, 0)
    };
    let short_id = &random_uuid_v4()[..12];
    let saved = pg_lqa::record_qa_inspection_and_accrue_ledger(
        pool,
        RecordQaInspectionInput {
            inspection_id: format!("qa:{slice_id}:{short_id}"),
            project_id: slice_pid.to_string(),
            slice_id,
            revision_hash: rev_hash,
            palette_drift_max: dto.palette_drift_max,
            line_width_cv: dto.line_width_cv,
            mobile_375_ok: dto.mobile375_ok,
            rights_bom_ok: dto.rights_bom_ok,
            redline_strokes: strokes_val,
            verdict,
            reviewer_user_id: actor_id,
            now_iso: format_iso8601_utc(now_ms()),
            accrual,
        },
    )
    .map_err(map_pg_rw_err)?;
    let accrued = saved["ledgerAccrued"].as_bool().unwrap_or(false);
    Ok(private_no_store_json(
        201,
        &json!({
            "inspection": saved["inspection"],
            "qaSummary": {
                "checks": {
                    "paletteDriftOk": pal_ok,
                    "lineWidthCvOk": line_ok,
                    "colorscriptMoodOk": mood_ok,
                    "mobile375Ok": dto.mobile375_ok,
                    "rightsBomOk": dto.rights_bom_ok,
                },
                "passedCount": 5 - failed.len(),
                "totalChecks": 5,
                "failedChecks": failed,
                "recommendedVerdict": recommended,
                "hardBlockedForApproval": !dto.rights_bom_ok,
            },
            "slice": saved["slice"],
            "ledgerAccrual": {
                "accrued": accrued,
                "cutsAdded": if accrued { cuts_added } else { 0 },
                "amountAddedKrw": if accrued { amt_added } else { 0 },
                "ledgerEntry": saved["ledgerEntry"],
            },
        }),
    ))
}

pub(super) fn get_pipeline_matrix(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    reject_unknown_query(req, &["weeks", "episodeIds", "asOf"]).map_err(private_no_store_err)?;
    let weeks = match req.query_first("weeks") {
        None => 5usize,
        Some(v) => v
            .parse::<usize>()
            .ok()
            .filter(|n| (1..=12).contains(n))
            .ok_or_else(|| {
                private_no_store_err(ApiError::bad_request("weeks는 1~12 사이 정수여야 해요."))
            })?,
    };
    let explicit_eps = req
        .query_first("episodeIds")
        .map(|v| {
            check(v.trim().len() <= 2_000, "episodeIds 길이 초과")?;
            let mut u = Vec::new();
            for p in v.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                if !u.iter().any(|x: &String| x == p) {
                    u.push(p.to_string());
                }
            }
            Ok::<_, ApiError>(u)
        })
        .transpose()
        .map_err(private_no_store_err)?;
    let as_of_ms = match req.query_first("asOf") {
        None => now_ms() as i64,
        Some(v) => parse_iso8601_ms(v).ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("asOf 시각 형식 오류"))
        })?,
    };
    let as_of_iso = format_iso8601_utc(as_of_ms.max(0) as u64);
    let _ = pg_div::resolve_actor_access(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    let slices = pg_div::list_project_slices(pool, &project_id).map_err(map_pg_rw_err)?;
    let active_locks = pg_lqa::count_active_locks(pool, &project_id, Some(&as_of_iso))
        .map_err(map_pg_rw_err)?;

    let mut ep_list = match explicit_eps {
        Some(ref l) if !l.is_empty() => l.clone(),
        _ => {
            let mut s: Vec<String> = slices
                .iter()
                .filter_map(|x| x["episodeId"].as_str().map(str::to_string))
                .collect();
            s.sort_by(|a, b| natural_cmp(a, b));
            s.dedup();
            s
        }
    };
    ep_list.truncate(weeks);
    let mut agg: BTreeMap<&str, (usize, usize, usize, usize, std::collections::BTreeSet<String>)> =
        STAGE_CODES
            .iter()
            .map(|&st| (st, (0, 0, 0, 0, std::collections::BTreeSet::new())))
            .collect();
    let (mut tot_ov, mut tot_rt, mut tot_ex, mut tot_sl, mut ripple) = (0, 0, 0, 0, 0);
    let mut episodes = Vec::with_capacity(ep_list.len());
    let r4 = |a: i64, b: i64| {
        if b > 0 {
            ((a as f64 / b as f64) * 10_000.0).round() / 10_000.0
        } else {
            0.0
        }
    };
    for (ep_idx, ep_id) in ep_list.iter().enumerate() {
        let ep_s: Vec<&Value> = slices
            .iter()
            .filter(|s| s["episodeId"].as_str() == Some(ep_id.as_str()))
            .collect();
        let (mut ep_c, mut ep_done, mut ep_ov, mut ep_rt) = (0i64, 0i64, 0usize, 0usize);
        let mut cells = Vec::with_capacity(STAGE_CODES.len());
        for st in STAGE_CODES {
            let ss: Vec<&Value> = ep_s
                .iter()
                .copied()
                .filter(|s| s["stageCode"].as_str() == Some(st))
                .collect();
            let (mut tc, mut ac, mut sc, mut op, mut rt, mut ov, mut ex) =
                (0i64, 0i64, 0i64, 0, 0, 0, 0);
            let (mut dues, mut assignees) = (Vec::new(), Vec::new());
            for s in &ss {
                let (cs, ce) = cut_range(s);
                let cnt = ce - cs + 1;
                tc += cnt;
                let status = s["status"].as_str().unwrap_or("");
                if is_done(s) {
                    ac += cnt;
                } else {
                    op += 1;
                    if s["dueAt"]
                        .as_str()
                        .and_then(parse_iso8601_ms)
                        .is_some_and(|m| m < as_of_ms)
                    {
                        ov += 1;
                    }
                    if s["leaseExpiresAt"]
                        .as_str()
                        .and_then(parse_iso8601_ms)
                        .is_some_and(|m| m < as_of_ms)
                    {
                        ex += 1;
                    }
                }
                if status == "stitched" {
                    sc += cnt;
                }
                if status == "retake" {
                    rt += 1;
                }
                if let Some(due) = s["dueAt"].as_str() {
                    dues.push(due.to_string());
                }
                if let Some(a) = s["assigneeUserId"].as_str() {
                    if !assignees.iter().any(|x: &String| x == a) {
                        assignees.push(a.to_string());
                    }
                }
            }
            dues.sort();
            let cell_st = if ss.is_empty() {
                "not_started"
            } else if ss.iter().all(|s| s["status"].as_str() == Some("stitched")) {
                "stitched"
            } else if ss.iter().all(|s| is_done(s)) {
                "approved"
            } else if ov > 0 {
                "blocked"
            } else if rt > 0 {
                "retake"
            } else {
                "in_progress"
            };
            if let Some(a) = agg.get_mut(st) {
                a.0 += op;
                a.1 += ov;
                a.2 += rt;
                a.3 += ex;
                if ov > 0 || rt > 0 || ex > 0 {
                    a.4.insert(ep_id.clone());
                }
            }
            ep_c += tc;
            ep_done += ac;
            ep_ov += ov;
            ep_rt += rt;
            tot_sl += ss.len();
            tot_ex += ex;
            cells.push(json!({
                "stageCode": st, "sliceCount": ss.len(), "totalCuts": tc, "approvedCuts": ac,
                "stitchedCuts": sc, "retakeCount": rt, "overdueSliceCount": ov, "expiredLeaseCount": ex,
                "completionRate": r4(ac, tc), "status": cell_st, "earliestDueAt": dues.first(),
                "assigneeUserIds": assignees,
            }));
        }
        tot_ov += ep_ov;
        tot_rt += ep_rt;
        if ep_ov > 0 || ep_rt >= 2 {
            ripple += 1;
        }
        episodes.push(json!({
            "episodeId": ep_id, "weekSlot": format!("W+{ep_idx}"), "totalSlices": ep_s.len(),
            "totalCuts": ep_c, "completedCuts": ep_done, "completionRate": r4(ep_done, ep_c),
            "overdueCount": ep_ov, "retakeCount": ep_rt, "stages": cells,
        }));
    }
    let (mut bottlenecks, mut any_crit) = (Vec::new(), false);
    for st in STAGE_CODES {
        let (op, ov, rt, ex, eps) = &agg[st];
        let score = ov * 4 + rt * 3 + ex * 2 + op;
        if score == 0 {
            continue;
        }
        let sev = if *ov >= 2 || score >= 12 {
            any_crit = true;
            "critical"
        } else if *ov >= 1 || *rt >= 2 || score >= 7 {
            "high"
        } else if *rt >= 1 || *ex >= 1 {
            "medium"
        } else {
            "low"
        };
        let rec = if *ov > 0 {
            format!("{st} 공정 마감 지연({ov}건) 해소 위해 유휴 작업자 분할 투입 권장")
        } else if *rt > 0 {
            format!("{st} 공정 리테이크({rt}건) 집중 발생 — AD 레드라인 피드백 우선 처리 필요")
        } else if *ex > 0 {
            format!("{st} 공정 만료 리스({ex}건) 재배정 검토 필요")
        } else {
            format!("{st} 공정 진행 슬라이스({op}건) 정상 추적 중")
        };
        bottlenecks.push((
            score,
            json!({
                "stageCode": st, "severity": sev, "score": score, "openSlices": op,
                "overdueSlices": ov, "retakeSlices": rt, "expiredLeases": ex,
                "affectedEpisodes": eps.iter().cloned().collect::<Vec<_>>(),
                "recommendation": rec,
            }),
        ));
    }
    bottlenecks.sort_by_key(|a| std::cmp::Reverse(a.0));
    let health = if tot_ov > 0 || any_crit {
        "critical"
    } else if tot_rt > 0 || tot_ex > 0 {
        "watch"
    } else {
        "healthy"
    };
    Ok(private_no_store_json(
        200,
        &json!({
            "projectId": project_id,
            "generatedAt": as_of_iso,
            "windowWeeks": weeks,
            "stages": STAGE_CODES,
            "episodes": episodes,
            "bottlenecks": bottlenecks.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
            "riskSummary": {
                "overallHealth": health, "totalEpisodes": ep_list.len(), "totalSlices": tot_sl,
                "overdueSlices": tot_ov, "retakeSlices": tot_rt, "expiredLeases": tot_ex,
                "delayRippleRiskEpisodes": ripple, "activeLocksCount": active_locks,
            },
        }),
    ))
}

pub(super) fn get_royalty_ledger(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    reject_unknown_query(
        req,
        &[
            "episodeId",
            "payeeUserId",
            "settlementModel",
            "grossRevenueKrw",
            "platformFeeBps",
            "withholdingTaxBps",
        ],
    )
    .map_err(private_no_store_err)?;
    let ep_f = req
        .query_first("episodeId")
        .map(|v| require_id_pg(v, "episodeId"))
        .transpose()?;
    let payee_f = req
        .query_first("payeeUserId")
        .map(|v| require_id_pg(v, "payeeUserId"))
        .transpose()?;
    let model_f = match req.query_first("settlementModel") {
        None => None,
        Some(v) if SETTLEMENT_MODELS.contains(&v) => Some(v.to_string()),
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "settlementModel 값이 올바르지 않아요.",
            )))
        }
    };
    let gross_rev =
        parse_q_i64(req, "grossRevenueKrw", 0, 10_000_000_000_000).map_err(private_no_store_err)?;
    let platform_bps =
        parse_q_i64(req, "platformFeeBps", 3_000, 9_000).map_err(private_no_store_err)?;
    let tax_bps =
        parse_q_i64(req, "withholdingTaxBps", 330, 5_000).map_err(private_no_store_err)?;

    let access =
        pg_div::resolve_actor_access(pool, &actor_id, &project_id).map_err(map_pg_rw_err)?;
    let can_all = access.is_pd || access.is_ad;
    if !can_all && payee_f.as_deref().is_some_and(|p| p != actor_id) {
        return Err(private_no_store_err(ApiError::forbidden(
            "타 작업자의 정산 원장은 PD 또는 AD만 조회할 수 있어요.",
        )));
    }
    let target_payee = if can_all {
        payee_f
    } else {
        Some(actor_id)
    };
    let rows = pg_lqa::list_project_royalty_ledger(
        pool,
        RoyaltyLedgerFilter {
            project_id: project_id.clone(),
            episode_id: ep_f,
            payee_user_id: target_payee,
            settlement_model: model_f,
        },
    )
    .map_err(map_pg_rw_err)?;

    let net_rev = ((gross_rev as u128) * ((10_000 - platform_bps) as u128) / 10_000) as i64;
    let mut by_model: BTreeMap<&str, (usize, i64, i64)> =
        SETTLEMENT_MODELS.iter().map(|&m| (m, (0, 0, 0))).collect();
    let (mut t_cuts, mut t_base, mut t_roy, mut t_gross, mut t_tax, mut t_net, mut t_rec, mut t_rem) =
        (0, 0, 0, 0, 0, 0, 0, 0);
    let mut entries = Vec::with_capacity(rows.len());
    for row in rows {
        let model = row["settlementModel"]
            .as_str()
            .unwrap_or("hybrid-base-plus-royalty");
        let (cuts, base, bps, mg) = (
            row["approvedCuts"].as_i64().unwrap_or(0),
            row["baseAmountKrw"].as_i64().unwrap_or(0),
            row["royaltyBps"].as_i64().unwrap_or(0),
            row["mgBalanceKrw"].as_i64().unwrap_or(0),
        );
        let (mut roy, mut rec, mut rem) = (0i64, 0i64, mg);
        if model == "hybrid-base-plus-royalty" {
            roy = ((net_rev as u128) * (bps as u128) / 10_000) as i64;
        } else if model == "mg-recoup-rs" {
            let earned = ((net_rev as u128) * (bps as u128) / 10_000) as i64;
            rec = mg.min(earned);
            rem = (mg - rec).max(0);
            roy = (earned - mg).max(0);
        }
        let gross_p = base + roy;
        let tax_p = ((gross_p as u128) * (tax_bps as u128) / 10_000) as i64;
        let net_p = gross_p - tax_p;
        t_cuts += cuts;
        t_base += base;
        t_roy += roy;
        t_gross += gross_p;
        t_tax += tax_p;
        t_net += net_p;
        t_rec += rec;
        t_rem += rem;
        if let Some(m) = by_model.get_mut(model) {
            m.0 += 1;
            m.1 += gross_p;
            m.2 += net_p;
        }
        let mut o = row.as_object().cloned().unwrap_or_default();
        for (k, v) in [
            ("basePayoutKrw", base),
            ("royaltyPayoutKrw", roy),
            ("mgRecoupedKrw", rec),
            ("remainingMgBalanceKrw", rem),
            ("grossPayoutKrw", gross_p),
            ("withholdingTaxKrw", tax_p),
            ("netPayoutKrw", net_p),
        ] {
            o.insert(k.into(), json!(v));
        }
        entries.push(Value::Object(o));
    }
    let by_model_map: Map<String, Value> = by_model
        .into_iter()
        .map(|(k, (c, g, n))| (k.into(), json!({ "entries": c, "grossPayoutKrw": g, "netPayoutKrw": n })))
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "projectId": project_id,
            "viewerScope": if can_all { "all" } else { "self" },
            "parameters": {
                "grossRevenueKrw": gross_rev,
                "platformFeeBps": platform_bps,
                "netRevenueKrw": net_rev,
                "withholdingTaxBps": tax_bps,
            },
            "entries": entries,
            "summary": {
                "entryCount": entries.len(),
                "totalApprovedCuts": t_cuts,
                "totalBaseAmountKrw": t_base,
                "totalRoyaltyPayoutKrw": t_roy,
                "totalGrossPayoutKrw": t_gross,
                "totalWithholdingTaxKrw": t_tax,
                "totalNetPayoutKrw": t_net,
                "totalMgRecoupedKrw": t_rec,
                "totalRemainingMgBalanceKrw": t_rem,
                "byModel": Value::Object(by_model_map),
            },
        }),
    ))
}
