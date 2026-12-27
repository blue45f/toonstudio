#![forbid(unsafe_code)]
//! `0053` 제작 프로젝트 목록 요약 및 개인 수신함(6개 버킷) 파생 투영.

use std::collections::{BTreeMap, HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::pg_rw::{PgRwClient, PgRwError};
use crate::routes::production_collaboration::project_aggregate::{
    derive_critical_path_schedule, episode_id_for_scope, get_arr, i64_f, opt_str, str_f, str_vec,
    CLOSED_TASK_STATUSES, REVIEW_TASK_STATUSES,
};

use super::super::{map_prod_pg_error, sql, INVALID_USER_MSG};
use super::{ProductionProjectAccess, ProductionProjectRecord};

/// 공개 응답·영수증에서 외부 검수 토큰 다이제스트와 외부 결제 참조 키를 제거한다.
pub fn redact_project_aggregate(aggregate: &Value) -> Value {
    let mut out = aggregate.clone();
    if let Some(obj) = out.as_object_mut() {
        if let Some(arr) = obj.get_mut("externalReviewAccesses").and_then(Value::as_array_mut) {
            for item in arr {
                if let Some(m) = item.as_object_mut() {
                    m.remove("tokenDigest");
                    m.remove("token_digest");
                }
            }
        }
        if let Some(arr) = obj.get_mut("paymentRecords").and_then(Value::as_array_mut) {
            for item in arr {
                if let Some(m) = item.as_object_mut() {
                    m.remove("externalPaymentRef");
                    m.remove("external_payment_ref");
                }
            }
        }
    }
    out
}

pub(super) async fn require_active_user_client(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
) -> Result<(), PgRwError> {
    if client
        .query_opt(sql::SELECT_ACTIVE_USER_CLIENT_SQL, &[&actor_user_id])
        .await
        .map_err(map_prod_pg_error)?
        .is_none()
    {
        return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
    }
    Ok(())
}

pub(super) async fn require_active_user_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
) -> Result<(), PgRwError> {
    if tx
        .query_opt(sql::SELECT_ACTIVE_USER_FOR_SHARE_SQL, &[&actor_user_id])
        .await
        .map_err(map_prod_pg_error)?
        .is_none()
    {
        return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
    }
    Ok(())
}

fn project_summary_entry(
    agg: &Value,
    access: ProductionProjectAccess,
    now_i64: i64,
) -> (i64, i64, String, Value) {
    let tasks = get_arr(agg, "tasks");
    let open: Vec<&Value> = tasks
        .iter()
        .filter(|t| !CLOSED_TASK_STATUSES.contains(&str_f(t, "status")))
        .collect();
    let mut pub_dues: Vec<i64> = open
        .iter()
        .filter(|t| {
            let pk = str_f(t, "processKey").to_ascii_lowercase();
            pk.contains("publication") || pk.contains("publish") || pk.contains("release")
        })
        .filter_map(|t| opt_str(t, "dueAt").and_then(parse_iso8601_ms))
        .collect();
    pub_dues.sort_unstable();
    let crit_risk = get_arr(agg, "risks")
        .into_iter()
        .filter(|r| {
            matches!(str_f(r, "status"), "open" | "mitigating")
                && i64_f(r, "probability").unwrap_or(0) * i64_f(r, "impact").unwrap_or(0) >= 12
        })
        .count() as i64;
    let overdue = open
        .iter()
        .filter(|t| {
            opt_str(t, "dueAt")
                .and_then(parse_iso8601_ms)
                .is_some_and(|d| d < now_i64)
        })
        .count() as i64;
    let blocked = open
        .iter()
        .filter(|t| matches!(str_f(t, "status"), "blocked" | "needs-input"))
        .count() as i64;
    let unassigned = open
        .iter()
        .filter(|t| str_vec(t, "assignmentIds").is_empty())
        .count() as i64;
    let review_cnt = open
        .iter()
        .filter(|t| REVIEW_TASK_STATUSES.contains(&str_f(t, "status")))
        .count() as i64;
    let eps = get_arr(agg, "episodes");
    let active_eps = eps
        .iter()
        .filter(|e| !matches!(str_f(e, "state"), "published" | "cancelled"))
        .count();
    let ready_buf = eps
        .iter()
        .filter(|e| str_f(e, "state") == "publish-ready")
        .count();
    let sch = derive_critical_path_schedule(agg, now_i64);
    let health = (100
        - (crit_risk * 12).min(36)
        - (overdue * 6).min(30)
        - (blocked * 6).min(24)
        - (unassigned * 3).min(12)
        - (review_cnt * 2).min(10))
    .max(0);
    let next_rel = pub_dues
        .first()
        .map(|&ms| format_iso8601_utc(ms.max(0) as u64));
    let sort_rel = pub_dues.first().copied().unwrap_or(i64::MAX);
    let title = str_f(agg, "title").to_string();
    let value = json!({
        "projectId": agg["projectId"],
        "workId": agg["workId"],
        "title": agg["title"],
        "coverImageUrl": agg.get("coverImageUrl").cloned().unwrap_or(Value::Null),
        "collaborationModel": agg["collaborationModel"],
        "revision": agg["revision"],
        "updatedAt": agg["updatedAt"],
        "access": access.to_json(),
        "healthScore": health,
        "activeEpisodeCount": active_eps,
        "readyBufferCount": ready_buf,
        "criticalRiskCount": crit_risk,
        "overdueTaskCount": overdue,
        "blockedTaskCount": blocked,
        "unassignedTaskCount": unassigned,
        "reviewTaskCount": review_cnt,
        "reviewWaitingCount": review_cnt,
        "nextReleaseAt": next_rel,
        "forecastFinishAt": sch["projectFinishAt"],
        "scheduleConfidencePercent": sch["confidencePercent"],
    });
    (health, sort_rel, title, value)
}

pub fn project_collaboration_summaries(records: &[ProductionProjectRecord], now_ms: u64) -> Value {
    let now_i64 = i64::try_from(now_ms).unwrap_or(i64::MAX);
    let mut rows: Vec<(i64, i64, String, Value)> = records
        .iter()
        .map(|rec| project_summary_entry(&rec.aggregate, rec.access, now_i64))
        .collect();
    rows.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let projects: Vec<Value> = rows.into_iter().map(|(_, _, _, v)| v).collect();
    json!({ "projects": projects })
}

pub fn derive_actor_personal_inbox(
    records: &[ProductionProjectRecord],
    actor_user_id: &str,
    now_ms: u64,
) -> Value {
    let today_iso = format_iso8601_utc(now_ms);
    let today = today_iso.get(..10).unwrap_or("");
    let buckets = [
        "dueToday",
        "inProgress",
        "review",
        "ready",
        "waitingInput",
        "blockingOthers",
    ];
    let mut items_map: BTreeMap<(usize, i64, String, String), Value> = BTreeMap::new();
    let mut dedup: HashSet<String> = HashSet::new();
    for rec in records {
        let agg = &rec.aggregate;
        let pids: HashSet<String> = get_arr(agg, "parties")
            .into_iter()
            .filter(|p| opt_str(p, "accountUserId") == Some(actor_user_id))
            .map(|p| str_f(&p, "id").to_string())
            .collect();
        let asgn_ids: Vec<String> = get_arr(agg, "assignments")
            .into_iter()
            .filter(|a| pids.contains(str_f(a, "partyId")) && str_f(a, "status") == "active")
            .map(|a| str_f(&a, "id").to_string())
            .collect();
        let tasks = get_arr(agg, "tasks");
        let by_id: HashMap<&str, &Value> = tasks.iter().map(|t| (str_f(t, "id"), t)).collect();
        let incomplete_dep = |t: &Value| {
            str_vec(t, "dependencyTaskIds").iter().any(|dep_id| {
                by_id
                    .get(dep_id.as_str())
                    .is_none_or(|dep| !CLOSED_TASK_STATUSES.contains(&str_f(dep, "status")))
            })
        };
        let pid = str_f(agg, "projectId");
        for aid in &asgn_ids {
            for t in &tasks {
                let (tid, st) = (str_f(t, "id"), str_f(t, "status"));
                let is_owner = str_vec(t, "assignmentIds").iter().any(|id| id == aid);
                let is_rev = str_vec(t, "reviewerAssignmentIds").iter().any(|id| id == aid);
                let closed = CLOSED_TASK_STATUSES.contains(&st);
                let due_today = is_owner
                    && !closed
                    && opt_str(t, "dueAt")
                        .and_then(parse_iso8601_ms)
                        .is_some_and(|ms| {
                            format_iso8601_utc(ms.max(0) as u64).get(..10) == Some(today)
                        });
                let waiting_dep = incomplete_dep(t);
                let flags = [
                    due_today,
                    is_owner && st == "in-progress",
                    is_rev && REVIEW_TASK_STATUSES.contains(&st),
                    is_owner && matches!(st, "ready" | "draft") && !waiting_dep,
                    is_owner && (st == "needs-input" || waiting_dep),
                    is_owner
                        && !closed
                        && tasks
                            .iter()
                            .any(|c| str_vec(c, "dependencyTaskIds").iter().any(|d| d == tid)),
                ];
                for (bidx, &matched) in flags.iter().enumerate() {
                    if !matched {
                        continue;
                    }
                    let bname = buckets[bidx];
                    if !dedup.insert(format!("{bname}:{pid}:{tid}")) {
                        continue;
                    }
                    let due_ms = opt_str(t, "dueAt")
                        .and_then(parse_iso8601_ms)
                        .unwrap_or(i64::MAX);
                    let ep_id = t.get("scope").and_then(episode_id_for_scope);
                    let est = t
                        .pointer("/estimateHours/likely")
                        .cloned()
                        .unwrap_or(Value::Null);
                    items_map.insert(
                        (
                            bidx,
                            due_ms,
                            str_f(t, "title").to_string(),
                            format!("{pid}:{tid}"),
                        ),
                        json!({
                            "bucket": bname,
                            "projectId": agg["projectId"],
                            "projectTitle": agg["title"],
                            "taskId": tid,
                            "taskTitle": t["title"],
                            "processKey": t["processKey"],
                            "status": st,
                            "dueAt": t.get("dueAt").cloned().unwrap_or(Value::Null),
                            "estimateHours": est,
                            "episodeId": ep_id,
                        }),
                    );
                }
            }
        }
    }
    let items: Vec<Value> = items_map.into_values().collect();
    let mut counts = Map::new();
    for b in buckets {
        counts.insert(
            b.to_string(),
            json!(items.iter().filter(|i| str_f(i, "bucket") == b).count()),
        );
    }
    json!({ "items": items, "counts": counts })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::production_collaboration::projects::ProductionMutationResponse;

    #[test]
    fn redact_project_aggregate_strips_digest_and_payment_ref_from_public_json() {
        let raw = json!({
            "projectId": "proj-1",
            "workId": "work-1",
            "externalReviewAccesses": [{ "id": "rev-1", "tokenDigest": "sha256:secret", "label": "편집자" }],
            "paymentRecords": [{ "id": "pay-1", "externalPaymentRef": "toss_secret_key", "status": "verified-paid" }],
        });
        let access = ProductionProjectAccess {
            view: true, comment: true, edit: true, manage: true, owner: true, role: Some("owner"),
        };
        let rec_json = ProductionProjectRecord { aggregate: raw.clone(), access }.to_json();
        let mut_json = ProductionMutationResponse { aggregate: raw.clone(), derived: None }.to_json();
        for out in [redact_project_aggregate(&raw), rec_json, mut_json] {
            let s = out.to_string();
            assert!(!s.contains("tokenDigest"), "leaked tokenDigest: {s}");
            assert!(!s.contains("sha256:secret"), "leaked digest value: {s}");
            assert!(!s.contains("externalPaymentRef"), "leaked externalPaymentRef: {s}");
            assert!(!s.contains("toss_secret_key"), "leaked payment key: {s}");
            assert!(s.contains("rev-1") && s.contains("pay-1"));
        }
    }
}
